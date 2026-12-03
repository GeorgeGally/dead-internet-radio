require 'net/http'
require 'open3'
require 'socket'

class AceStepManager
  class StartupError < StandardError; end

  ACE_STEP_DIR = Rails.root.join('ACE-Step-1.5').freeze
  HEALTH_PATH = '/health'
  STARTUP_TIMEOUT = 120
  HEALTH_POLL_INTERVAL = 2
  HEALTH_TIMEOUT = 3
  IDLE_TIMEOUT = 60

  class << self
    # Only the generation PC has it; apps1 hands renders over (GenerationLine).
    def installed?
      ACE_STEP_DIR.exist?
    end

    def healthy?
      uri = URI(ace_step_url)
      http = Net::HTTP.new(uri.host, uri.port)
      http.open_timeout = HEALTH_TIMEOUT
      http.read_timeout = HEALTH_TIMEOUT
      resp = http.get(HEALTH_PATH)
      # Same test as generate.py: another app on the port can answer 200 too.
      resp.is_a?(Net::HTTPOK) && JSON.parse(resp.body).dig('data', 'status') == 'ok'
    rescue Errno::ECONNREFUSED, Errno::ECONNRESET, Net::OpenTimeout, Net::ReadTimeout, Errno::EADDRNOTAVAIL, JSON::ParserError, TypeError
      false
    end

    def port_taken?
      uri = URI(ace_step_url)
      Socket.tcp(uri.host, uri.port, connect_timeout: HEALTH_TIMEOUT).close
      true
    rescue SystemCallError, SocketError, IOError
      false
    end

    def start!
      return true if healthy?
      raise StartupError, "port #{ace_step_port} is taken by another app" if port_taken?
      check_memory!

      start_cmd = startup_command
      Rails.logger.info "[AceStepManager] Starting ACE-Step: #{start_cmd}"

      pid = spawn_process(start_cmd)
      cache_pid(pid)
      start_watchdog

      wait_for_healthy
      Rails.logger.info "[AceStepManager] ACE-Step started (PID #{pid})"
      true
    rescue StartupError => e
      Rails.logger.error "[AceStepManager] Failed to start ACE-Step: #{e.message}"
      clear_pid
      raise
    end

    def acquire
      start! unless healthy?

      session = AceStepSession.create!(
        job_type: 'GenerateShowJob',
        last_activity_at: Time.current
      )
      Rails.logger.info "[AceStepManager] Acquired session ##{session.id}"
      session
    end

    def release(session)
      session&.destroy
      Rails.logger.info "[AceStepManager] Released session ##{session&.id}"
      AceStepCleanupJob.set(wait: IDLE_TIMEOUT.seconds).perform_later
    end

    def stop!
      port = ace_step_port

      shutdown_script = ACE_STEP_DIR.join('close_api_server.sh')
      if shutdown_script.exist?
        system(shutdown_script.to_s, '--port', port.to_s, '--force')
      else
        pid = read_pid
        if pid && process_running?(pid)
          Process.kill('TERM', pid)
          wait_for_exit(pid)
        end
      end

      AceStepSession.delete_all
      clear_pid
      Rails.logger.info "[AceStepManager] ACE-Step stopped"
    end

    def status
      running = healthy?
      pid = read_pid
      sessions = AceStepSession.count
      { running: running, pid: pid, sessions: sessions }
    end

    def reinitialize!
      uri = URI("#{ace_step_url}/v1/reinitialize")
      http = Net::HTTP.new(uri.host, uri.port)
      req = Net::HTTP::Post.new(uri)
      req['Content-Type'] = 'application/json'
      resp = http.request(req)
      Rails.logger.info "[AceStepManager] Reinitialize: #{resp.code}"
      resp.is_a?(Net::HTTPOK)
    rescue => e
      Rails.logger.warn "[AceStepManager] Reinitialize failed: #{e.message}"
      false
    end

    private

    def ace_step_url
      ENV.fetch('ACE_STEP_URL', 'http://localhost:8001')
    end

    def ace_step_port
      ENV.fetch('ACE_STEP_PORT', '8001').to_i
    end

    def startup_command
      # Skip shell scripts — they have interactive prompts (git update check)
      # that hang when stdin is /dev/null. Use uv directly.
      ['uv', 'run', 'acestep-api', '--port', ace_step_port.to_s]
    end

    def spawn_process(cmd)
      logfile = Rails.root.join('log', 'ace_step.log').to_s
      env = {
        'ACESTEP_NO_INIT' => 'true',
        'CHECK_UPDATE' => 'false',
        'ACESTEP_SAVE_MEMORY' => '1',
        # The 4B LM is the biggest resident model; 1.7B plans structure fine for mostly instrumental tracks.
        'ACESTEP_LM_MODEL_PATH' => ENV.fetch('ACESTEP_LM_MODEL_PATH', 'acestep-5Hz-lm-4B'),
        # Same as start-ace-step.sh: 4B LM plans songs, smallest decode chunks.
        'ACESTEP_INIT_LLM' => ENV.fetch('ACESTEP_INIT_LLM', 'true'),
        'ACESTEP_MLX_VAE_CHUNK' => ENV.fetch('ACESTEP_MLX_VAE_CHUNK', '96'),
        'ACESTEP_VAE_DECODE_CHUNK_SIZE' => ENV.fetch('ACESTEP_VAE_DECODE_CHUNK_SIZE', '256'),
        'ACESTEP_MPS_DECODE_OFFLOAD' => ENV.fetch('ACESTEP_MPS_DECODE_OFFLOAD', '1'),
        'ACESTEP_MPS_HALF' => ENV.fetch('ACESTEP_MPS_HALF', '1'),
        'ACESTEP_DROP_TORCH_DIT' => ENV.fetch('ACESTEP_DROP_TORCH_DIT', '1'),
        'ACESTEP_MLX_CACHE_LIMIT_GB' => ENV.fetch('ACESTEP_MLX_CACHE_LIMIT_GB', '1'),
        'ACESTEP_MLX_VAE_FP16' => ENV.fetch('ACESTEP_MLX_VAE_FP16', '1'),
        'ACESTEP_GENERATION_TIMEOUT' => ENV.fetch('ACESTEP_GENERATION_TIMEOUT', '3600'),
      }
      pid = Process.spawn(
        env,
        *cmd,
        chdir: ACE_STEP_DIR.to_s,
        pgroup: true,
        %i[out err] => [logfile, 'a']
      )
      Process.detach(pid)
      pid
    end

    # Kills ACE-Step if free memory drops too low, instead of letting the Mac freeze.
    # One per Rails process is enough; it idles while nothing listens on the port.
    # ACE-Step peaks near 21 GB; macOS finds the rest by compressing idle
    # apps (Chrome) and swapping, which is how renders always ran. With
    # swap already deep, that has nowhere to go and the Mac freezes
    # (2026-10-27: 13.6 GB in swap), so don't start.
    # (Swap "free" means little: macOS grows the swap files on demand.)
    MIN_FREE_GB = ENV.fetch('ACESTEP_MIN_FREE_GB', '14').to_f
    MAX_SWAP_USED_GB = 8.0

    def check_memory!
      free, swap_used = memory_gb
      return if free.nil?
      return if free >= MIN_FREE_GB && (swap_used.nil? || swap_used <= MAX_SWAP_USED_GB)

      raise StartupError, format('not enough memory to render: %.0f GB free (needs %.0f), %.1f GB in swap. ' \
                                 'Quit Chrome or other apps and retry.', free, MIN_FREE_GB, swap_used.to_f)
    end

    # [GB the system can hand out now, GB swapped out]; nils if unknown.
    def memory_gb
      vm = `vm_stat 2>/dev/null`
      page = vm[/page size of (\d+)/, 1].to_i
      return [nil, nil] if page.zero?

      pages = %w[free inactive speculative purgeable].sum { |k| vm[/Pages #{k}:\s+(\d+)/, 1].to_i }
      swap = `sysctl -n vm.swapusage 2>/dev/null`[/used = ([\d.]+)M/, 1]
      [pages * page / 1024.0**3, swap && swap.to_f / 1024]
    end

    def start_watchdog
      return if @watchdog_pid && process_running?(@watchdog_pid)

      @watchdog_pid = Process.spawn(Rails.root.join('ace-step-watchdog.sh').to_s, ace_step_port.to_s,
                                    pgroup: true, %i[out err] => File::NULL)
      Process.detach(@watchdog_pid)
    end

    def wait_for_healthy
      STARTUP_TIMEOUT.step(0, -HEALTH_POLL_INTERVAL) do |remaining|
        return true if healthy?
        break if remaining <= 0
        sleep HEALTH_POLL_INTERVAL
      end
      raise StartupError, "ACE-Step did not become healthy within #{STARTUP_TIMEOUT}s"
    end

    def wait_for_exit(pid)
      30.times do
        return unless process_running?(pid)
        sleep 0.2
      end
      Process.kill('KILL', pid) rescue Errno::ESRCH
    end

    def process_running?(pid)
      Process.getpgid(pid)
      true
    rescue Errno::ESRCH
      false
    end

    def cache_pid(pid)
      # No expiry — the server is designed to idle indefinitely between jobs.
      # ponytail: memory-store cache loses the pid on restart; close_api_server.sh
      # (port-based kill) covers that case.
      Rails.cache.write('ace_step_pid', pid)
    end

    def read_pid
      Rails.cache.read('ace_step_pid')
    end

    def clear_pid
      Rails.cache.delete('ace_step_pid')
    end
  end
end

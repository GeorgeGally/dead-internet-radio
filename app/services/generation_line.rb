# The generation PC's end of admin generation, called through dir-pc-gate. A
# server without ACE-Step (apps1) leaves the job pending for the PC, which takes
# it, renders it, sends the show through `import`, then marks the job done with
# its folder. Marks repeat safely: the PC retries after a drop.
module GenerationLine
  # "<id> <render spec as JSON>", one line per job waiting for the PC.
  def self.waiting
    GenerationJob.pending.where("options->>'on_pc' = 'true'").order(:id)
                 .map { |job| "#{job.id} #{spec(job).to_json}" }
  end

  def self.spec(job)
    take = job.options&.fetch("take", nil)
    slot = job.generate_slot(("remix #{take.to_json}" if take))
    { slot: slot, tracks: job.track_count, dj_name: job.dj_name, crossfade: job.crossfade.to_i }.compact
  end

  def self.mark!(id, state, folder = nil)
    job = GenerationJob.find_by(id: id)
    return unless job

    job.with_lock do
      next unless job.pending? || job.running?

      case state
      when "queued" then job.update!(output_log: "Queued on the generation PC\n") if job.pending?
      when "generating" then job.update!(status: :running, started_at: Time.current, output_log: "Rendering on the generation PC\n")
      when "failed"
        reason = case folder
        when "timed-out-waiting-for-ace-step" then "timed out waiting for ACE-Step"
        when "out-of-gpu-memory" then "ACE-Step ran out of GPU memory"
        when "ace-step-generation-timeout" then "ACE-Step timed out during generation"
        end
        error = reason ? "ERROR: #{reason}\n" : "ERROR: the generation PC could not render this show\n"
        job.update!(status: :failed, completed_at: Time.current, output_log: "#{job.output_log}#{error}")
      when "done"
        if job.options&.dig("kind") == "rerender"
          show = RerenderTrackJob.finish_pc_rerender!(job, folder)
          job.update!(status: :done, completed_at: Time.current, show: show,
                      output_log: "#{job.output_log}Re-rendered on the library master (#{folder})\n")
        elsif job.options&.dig("kind") == "remix"
          home = SongHome.settle_take!(job, Show.find_by!(directory: folder))
          job.update!(status: :done, completed_at: Time.current,
                      output_log: "#{job.output_log}New take in #{home.name || home.slot} (#{folder})\n")
        else
          show = Show.find_by!(directory: folder)
          job.update!(status: :done, completed_at: Time.current, show: show,
                      output_log: "#{job.output_log}On air: #{folder}\n")
        end
      else raise ArgumentError, "no such state: #{state}"
      end
    end
    ShowReedit.complete!(job.reload) if job.done? || job.failed?
  end
end

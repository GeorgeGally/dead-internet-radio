# Streams audio masters straight off disk. The DB stores a *link* (path);
# the canonical file lives in output/<dir>/ (tracks) or mixes/ (mixes).
# No blobs in the DB, no static public/ copies.
class MediaController < ApplicationController
  def track
    stream Track.find(params[:id]).audio_path
  end

  def replaced
    track = Track.find(params[:id])
    stream SongReplaced.path(track.song, params[:stamp])
  end

  # The same master as a file the browser saves: "artist - title.mp3".
  def download
    track = Track.find(params[:id])
    path = track.audio_path
    return head :not_found unless path && File.exist?(path)

    send_file path, type: mime_for(path), disposition: "attachment",
                    filename: "#{track.artist} - #{track.title}".gsub(%r{[/\\]}, "-") + File.extname(path.to_s)
  end

  def voiceover
    stream Track.find(params[:id]).voiceover_path
  end

  def mix
    stream Show.find(params[:id]).mix_path
  end

  private

  # Serve the file with HTTP Range support so browser <audio> can seek.
  # Puma's default send_file returns the whole file (200) even for Range
  # requests, so partial content is handled explicitly here.
  # Range bodies are streamed in chunks: loading a whole song into memory
  # for every listener made a burst of track fetches stall or fail together.
  def stream(path)
    return head :not_found unless path && File.exist?(path)

    size = File.size(path)
    response.headers["Accept-Ranges"] = "bytes"
    type = mime_for(path)

    range = byte_range(request.headers["Range"], size)
    if range == :invalid
      response.headers["Content-Range"] = "bytes */#{size}"
      return head :range_not_satisfiable
    end

    if range
      first, last = range
      length = last - first + 1
      response.headers["Content-Range"] = "bytes #{first}-#{last}/#{size}"
      response.headers["Content-Length"] = length.to_s
      response.headers["Content-Type"] = type
      response.headers["Content-Disposition"] = "inline"
      self.status = :partial_content
      self.response_body = range_body(path, first, length)
    else
      send_file path, type: type, disposition: "inline"
    end
  end

  def byte_range(header, size)
    return nil if header.blank?

    match = header.to_s.match(/\Abytes=(\d*)-(\d*)\z/)
    return nil unless match

    if match[1].empty?
      return :invalid if match[2].empty?

      suffix = match[2].to_i
      return :invalid if suffix <= 0

      first = [ size - suffix, 0 ].max
      last = size - 1
    else
      first = match[1].to_i
      last = match[2].present? ? match[2].to_i : size - 1
      last = size - 1 if last >= size
    end

    return :invalid if first >= size || first > last

    [ first, last ]
  end

  def range_body(path, first, length)
    Enumerator.new do |chunks|
      File.open(path, "rb") do |io|
        io.seek(first)
        remaining = length
        while remaining.positive?
          chunk = io.read([ 64 * 1024, remaining ].min)
          break if chunk.nil? || chunk.empty?

          remaining -= chunk.bytesize
          chunks << chunk
        end
      end
    end
  end

  def mime_for(path)
    case File.extname(path.to_s).downcase
    when ".wav" then "audio/wav"
    when ".ogg" then "audio/ogg"
    when ".m4a", ".mp4" then "audio/mp4"
    else "audio/mpeg"
    end
  end
end

# frozen_string_literal: true

require "test_helper"
require "tmpdir"

class MediaControllerTest < ActionDispatch::IntegrationTest
  setup do
    @dir = Dir.mktmpdir
    @show = Show.create!(slot: "night", name: "Range", directory: @dir, status: :complete, kind: "show")
    File.binwrite(File.join(@dir, "01-song.mp3"), "ABCDEFGHIJKLMNOP")
    File.binwrite(File.join(@dir, "00-voice.mp3"), "voice-bytes")
    @track = @show.tracks.create!(
      position: 1, title: "Song", artist: "Band", duration_ms: 10_000,
      audio_file: "01-song.mp3", voiceover_file: "00-voice.mp3"
    )
  end

  teardown { FileUtils.rm_rf(@dir) }

  test "a closed range returns only those bytes" do
    get media_track_path(@track), headers: { "Range" => "bytes=0-3" }

    assert_response :partial_content
    assert_equal "ABCD", response.body
    assert_equal "bytes 0-3/16", response.headers["Content-Range"]
    assert_equal "bytes", response.headers["Accept-Ranges"]
    assert_equal "audio/mpeg", response.media_type
  end

  test "an open range returns the rest of the file" do
    get media_track_path(@track), headers: { "Range" => "bytes=10-" }

    assert_response :partial_content
    assert_equal "KLMNOP", response.body
    assert_equal "bytes 10-15/16", response.headers["Content-Range"]
  end

  test "a suffix range returns the tail Safari asks for" do
    get media_track_path(@track), headers: { "Range" => "bytes=-4" }

    assert_response :partial_content
    assert_equal "MNOP", response.body
    assert_equal "bytes 12-15/16", response.headers["Content-Range"]
  end

  test "an unsatisfiable range is refused" do
    get media_track_path(@track), headers: { "Range" => "bytes=40-50" }

    assert_response :range_not_satisfiable
    assert_equal "bytes */16", response.headers["Content-Range"]
  end

  test "a missing master is a 404, not a 500" do
    File.delete(File.join(@dir, "01-song.mp3"))
    get media_track_path(@track)

    assert_response :not_found
  end

  test "a voiceover is served with ranges too" do
    get media_track_voiceover_path(@track), headers: { "Range" => "bytes=0-4" }

    assert_response :partial_content
    assert_equal "voice", response.body
  end
end

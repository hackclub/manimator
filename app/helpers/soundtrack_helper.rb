module SoundtrackHelper
  # The editor's background music: the tracks script/compress_soundtrack.rb compressed and listed in
  # config/soundtrack.yml. Each is { "slug", "name", "file", "seconds" }. Empty (and the picker hidden) if the manifest
  # isn't there yet, so the editor still loads before the pipeline has run.
  def soundtrack_tracks
    @soundtrack_tracks ||= begin
      file = Rails.root.join("config/soundtrack.yml")
      file.exist? ? (YAML.safe_load(file.read)["tracks"] || []) : []
    end
  end

  # Seconds as m:ss, for a track's length next to its name.
  def soundtrack_duration(seconds)
    secs = seconds.round
    format("%d:%02d", secs / 60, secs % 60)
  end
end

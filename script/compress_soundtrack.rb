# Turns the raw soundtrack (the big studio mp3/wav/m4a files in soundtrack/, far too heavy for a browser to fetch and
# decode) into small, web-ready mp3s the editor's music picker can load, and writes config/soundtrack.yml listing each
# track's name, file and length for the view to render.
#
#   bin/rails runner script/compress_soundtrack.rb [name ...]
#
# Needs ffmpeg and ffprobe on PATH (brew install ffmpeg). Output goes to app/assets/audio/tracks/<slug>.mp3.
# Cached: a compressed file that already exists is never remade, so re-running is cheap and only picks up new tracks.
# Pass one or more base names to limit it to those.
require "yaml"
require "fileutils"
require "shellwords"

SRC = Rails.root.join("soundtrack")
OUT = Rails.root.join("app/assets/audio/tracks")
MANIFEST = Rails.root.join("config/soundtrack.yml")

# Web-ready settings: VBR ~95 kbps (-q:a 6) is plenty for music under a code editor and keeps each track a few MB, so
# it fetches and decodes quickly. Stereo, 44.1 kHz (what the audio engine and the chimes run at), metadata and any
# embedded cover art stripped (-map_metadata -1, -vn).
FFMPEG_ARGS = %w[-vn -map_metadata -1 -ac 2 -ar 44100 -q:a 6 -codec:a libmp3lame]

# Not songs: short musical stingers and gif beds, nothing to sit under the editor to.
SKIP = %w[gifs stings].freeze

# Which source wins when a track has several files: the final mp3 render first, then m4a, then the raw wav.
EXT_RANK = { ".mp3" => 0, ".m4a" => 1, ".wav" => 2 }.freeze

def have?(bin)
  system("which", bin, out: File::NULL, err: File::NULL)
end
abort "Need ffmpeg and ffprobe on PATH (brew install ffmpeg)" unless have?("ffmpeg") && have?("ffprobe")

# A track's name from its filename: drop the extension and any " - 20 min" / " - 15 min - intuitive" variant tail, so
# the alternate cuts of one song collapse to a single entry.
def base_of(file)
  File.basename(file, ".*").split(" - ").first
end

# Tidy a base name for showing: split runs like "FocalPoint" into "Focal Point", and lift an all-lowercase name
# ("gnomon") to "Gnomon". Names already spaced ("The Wallis Ballade", "Grant's Etude") are left as they are.
def display_name(base)
  spaced = base.gsub(/([a-z])([A-Z])/, '\1 \2')
  spaced == spaced.downcase ? spaced.capitalize : spaced
end

def slug_of(base)
  base.parameterize
end

def duration_of(path)
  out = `ffprobe -v error -show_entries format=duration -of default=nk=1:nw=1 #{Shellwords.escape(path.to_s)}`
  out.to_f
end

# One usable source per track: group every audio file by base name, drop the skips, and keep the best-ranked file —
# preferring one with no " - variant" tail so the plain cut wins over "- 20 min".
sources = Dir.children(SRC)
  .map { |f| SRC.join(f) }
  .select { |p| EXT_RANK.key?(p.extname.downcase) }
  .group_by { |p| base_of(p) }
  .reject { |base, _| SKIP.include?(base.downcase) }
  .transform_values do |paths|
    paths.min_by do |p|
      [ File.basename(p, ".*").include?(" - ") ? 1 : 0, EXT_RANK.fetch(p.extname.downcase, 9), p.to_s ]
    end
  end

only = ARGV.map(&:downcase)
sources = sources.select { |base, _| only.include?(base.downcase) } if only.any?

FileUtils.mkdir_p(OUT)
tracks = []

sources.sort_by { |base, _| base.downcase }.each do |base, src|
  slug = slug_of(base)
  out = OUT.join("#{slug}.mp3")
  unless out.exist?
    cmd = [ "ffmpeg", "-y", "-i", src.to_s, *FFMPEG_ARGS, out.to_s ]
    puts "compressing #{base}  (#{src.extname[1..]}, #{(src.size / 1e6).round(1)} MB)…"
    abort "ffmpeg failed on #{base}" unless system(*cmd, out: File::NULL, err: File::NULL)
    puts "  → #{out.basename} (#{(out.size / 1e6).round(2)} MB)"
  end
  tracks << { "slug" => slug, "name" => display_name(base), "file" => "tracks/#{slug}.mp3",
              "seconds" => duration_of(out).round(1) }
end

tracks.sort_by! { |t| t["name"].downcase }
MANIFEST.write(YAML.dump({ "tracks" => tracks }))
puts "wrote #{MANIFEST} with #{tracks.size} tracks"

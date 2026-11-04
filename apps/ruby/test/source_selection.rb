# frozen_string_literal: true

require "bundler"

gemfile = File.expand_path("../Gemfile", __dir__)

def dependency_for(gemfile, path:, version: nil)
  previous_path = ENV.fetch("PRIMATE_RUN_PATH", :unset)
  previous_version = ENV.fetch("PRIMATE_RUN_VERSION", :unset)

  path == :unset ?
    ENV.delete("PRIMATE_RUN_PATH") :
    ENV["PRIMATE_RUN_PATH"] = path
  version.nil? ?
    ENV.delete("PRIMATE_RUN_VERSION") :
    ENV["PRIMATE_RUN_VERSION"] = version

  definition = Bundler::Dsl.evaluate(gemfile, nil, {})
  definition.dependencies.find { |dependency| dependency.name == "primate-run" }
ensure
  previous_path == :unset ?
    ENV.delete("PRIMATE_RUN_PATH") :
    ENV["PRIMATE_RUN_PATH"] = previous_path
  previous_version == :unset ?
    ENV.delete("PRIMATE_RUN_VERSION") :
    ENV["PRIMATE_RUN_VERSION"] = previous_version
end

def assert(condition, message)
  raise message unless condition
end

default = dependency_for(gemfile, path: :unset)
assert(
  default.source.is_a?(Bundler::Source::Path),
  "default source is not local"
)
assert(
  default.source.path.to_s == "../../backends/ruby",
  "unexpected default path"
)

explicit_path = File.expand_path("../../../backends/ruby", __dir__)
explicit = dependency_for(gemfile, path: explicit_path)
assert(
  explicit.source.is_a?(Bundler::Source::Path),
  "explicit source is not local"
)
assert(
  explicit.source.path.expand_path.to_s == explicit_path,
  "explicit path was not retained"
)

published = dependency_for(gemfile, path: "", version: "= 99.0.0")
assert(
  !published.source.is_a?(Bundler::Source::Path),
  "published source is local"
)
assert(
  published.requirement.to_s == "= 99.0.0",
  "published version was not retained"
)

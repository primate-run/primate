# frozen_string_literal: true

require_relative "lib/primate/version"

Gem::Specification.new do |spec|
  spec.name = "primate-run"
  spec.version = Primate::VERSION
  spec.summary = "Ruby route handlers for the Primate web framework"
  spec.description =
    "Provides Ruby support for building web applications with the Primate framework"
  spec.authors = ["Primate Team"]
  spec.email = ["terrablue@proton.me"]
  spec.homepage = "https://primate.run"
  spec.license = "MIT"

  spec.metadata["homepage_uri"] = spec.homepage
  spec.metadata["source_code_uri"] = "https://repopack.com/project/primate"
  spec.metadata[
    "bug_tracker_uri"
  ] = "https://repopack.com/project/primate/tasks"

  spec.files = Dir["lib/**/*.rb", "sig/**/*.rbs"]

  spec.require_paths = ["lib"]
  spec.required_ruby_version = ">= 3.4.0"

  spec.add_development_dependency "bundler", "~> 4.0"
  spec.add_development_dependency "rake", "~> 13.0"
  spec.add_development_dependency "rbs", "~> 3.10"
  spec.add_development_dependency "ruby-lsp", "~> 0.26"
  spec.add_development_dependency "syntax_tree", "~> 6.3"
end

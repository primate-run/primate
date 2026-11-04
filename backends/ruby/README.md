# Primate Ruby gem

Primate Ruby integration.

## Development

This gem is maintained in `backends/ruby` of the Primate monorepo. Run its
focused checks from this directory:

```bash
gem build primate-run.gemspec
bundle install
bundle exec stree check 'lib/**/*.rb' primate-run.gemspec Rakefile
find lib -name '*.rb' -print0 | xargs -0 -n1 ruby -cw
bundle exec rbs -I sig validate
```

The `apps/ruby` fixture resolves this directory as a Bundler path dependency,
then builds and installs the gem into `vendor/bundle` for the WASI filesystem.
Monorepo builds and backend tests therefore exercise the in-tree source.

## Releases

The `primate-run` gem follows semantic versions. Build and publish releases
from this directory at an exact reviewed Primate revision. The gem remains the
public package name; moving its canonical source into the monorepo does not
change Ruby `require` paths.

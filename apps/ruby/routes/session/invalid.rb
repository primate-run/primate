require 'primate/route'
require 'primate/session'

Route.get do |request|
  Session.create(foo: 42)
  'unexpected session'
end

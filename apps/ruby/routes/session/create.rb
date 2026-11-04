require 'primate/route'
require 'primate/session'

Route.get do |request|
  Session.create(foo: request.query.try('foo') || 'bar')
  Session.get
end

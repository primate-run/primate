require 'primate/route'
require 'primate/response'

Route.get do |request|
  options = request.query.has?('created') ? { status: 201 } : {}
  Response.page({ id: request.path['id'], variant: 'dynamic' }, options)
end

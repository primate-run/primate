require 'primate/route'
require 'primate/response'

Route.get do |request|
  Response.abort(body: 'Not Found', status: 404)
end

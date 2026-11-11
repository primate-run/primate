require 'primate/route'
require 'primate/response'

Route.get do |request|
  Response.page({ name: 'Ada' })
end

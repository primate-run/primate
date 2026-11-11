require 'primate/route'
require 'primate/response'

Route.get do |request|
  Response.binary([0, 127, 128, 255])
end

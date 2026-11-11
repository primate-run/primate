require 'primate/route'
require 'primate/response'

Route.get do |request|
  Response.ws(
    open: proc { |socket| socket.call('send', 'hello') },
    message: proc { |socket, message| socket.call('send', message) },
  )
end

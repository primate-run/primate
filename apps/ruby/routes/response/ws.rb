require 'primate/route'
require 'primate/response'

$ws_closures ||= {}

Route.get do |request|
  scope = request.query.try('scope') || ''
  if request.query.has?('probe')
    next({ closures: $ws_closures.fetch(scope, 0) })
  end
  Response.ws(
    open: proc { |socket| socket.call('send', "open-#{scope}") },
    message: proc do |socket, message|
      if message.to_s == 'close'
        socket.call('close', 1000, 'done')
      else
        socket.call('send', "#{scope}:#{message}")
      end
    end,
    close: proc do |_socket, _code, _reason|
      $ws_closures[scope] = $ws_closures.fetch(scope, 0) + 1
    end,
  )
end

require 'primate/route'
require 'primate/response'

Route.get do |request|
  Response.sse do |source|
    source.call('send', 'open', 'hi!')
  end
end

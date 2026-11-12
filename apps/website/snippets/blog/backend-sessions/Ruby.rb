require 'primate/route'
require 'primate/session'

Route.get do |request|
  Session.create(user_id: 42)
  Session.get
end

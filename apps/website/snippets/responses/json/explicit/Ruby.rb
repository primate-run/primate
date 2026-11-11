require 'primate/route'
require 'primate/response'

Route.get do |request|
  Response.json({ ok: true }, { status: 201 })
end

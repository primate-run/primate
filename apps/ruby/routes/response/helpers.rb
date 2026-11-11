require 'primate/route'
require 'primate/response'

Route.get do |request|
  case request.query['type']
  when 'abort'
    Response.abort(body: 'teapot', status: 418)
  when 'binary'
    Response.binary([0, 127, 128, 255])
  when 'json'
    Response.json({ ok: true }, status: 201)
  when 'null'
    Response.null
  else
    Response.text('created', status: 202)
  end
end

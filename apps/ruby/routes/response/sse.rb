require 'primate/route'
require 'primate/response'

$sse_cleanups ||= {}
$sse_sources ||= {}

Route.get do |request|
  scope = request.query.try('scope') || ''
  if request.query.has?('emit')
    source = $sse_sources[scope]
    source.call('send', 'late', scope) if source
    next({ sent: !source.nil? })
  end
  if request.query.has?('probe')
    next({ cleanups: $sse_cleanups.fetch(scope, 0) })
  end
  hold = request.query.has?('hold')

  Response.sse do |source|
    source.call('send', 'scope', scope)
    $sse_sources[scope] = source if hold
    source.close unless hold
    proc do
      $sse_sources.delete(scope)
      $sse_cleanups[scope] = $sse_cleanups.fetch(scope, 0) + 1
    end
  end
end

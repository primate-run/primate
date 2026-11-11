# frozen_string_literal: true

module Response
  def self.page(props = {}, options = {})
    { __PRMT__: "page", props: props, options: options }
  end

  def self.abort(options)
    { __PRMT__: "abort", options: options }
  end

  def self.binary(body, options = {})
    { __PRMT__: "binary", body: body, options: options }
  end

  def self.json(body, options = {})
    { __PRMT__: "json", body: body, options: options }
  end

  def self.null
    { __PRMT__: "null" }
  end

  def self.text(body, options = {})
    { __PRMT__: "text", body: body, options: options }
  end

  def self.sse(options = {}, &body)
    raise ArgumentError, "block required" unless body

    { __PRMT__: "sse", body: body, options: options }
  end

  def self.ws(actions = {})
    { __PRMT__: "ws", actions: actions }
  end

  # Create a view response
  #
  # @param name [String] The view template name
  # @param props [Hash] Props to pass to the view
  # @param options [Hash] Additional view options
  # @return [Hash] Response object for the Primate framework
  def self.view(name, props = {}, options = {})
    { __PRMT__: "view", name: name, props: props, options: options }
  end

  # Create a redirect response
  #
  # @param location [String] URL to redirect to
  # @param options [Hash] Redirect options (status code, etc.)
  # @return [Hash] Response object for the Primate framework
  def self.redirect(location, status = nil)
    result = { __PRMT__: "redirect", location: location }
    result[:status] = status if status
    result
  end

  # Create an error response
  #
  # @param options [Hash] Error options
  # @return [Hash] Response object for the Primate framework
  def self.error(options = {})
    { __PRMT__: "error", options: options }
  end
end

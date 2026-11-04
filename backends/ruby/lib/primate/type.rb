# frozen_string_literal: true

require "json"

def type(value, helpers)
  type = helpers.type(value).to_s

  return value.to_i if type == "integer"

  return value.to_f if type == "float"

  return value == JS::True if type == "boolean"

  return value.to_s if type == "string"

  return nil if type == "nil"

  if type == "array"
    as_array = JS.global[:Array].from(value)
    return Array.new(as_array[:length].to_i) { type(as_array[_1], helpers) }
  end

  if type == "object"
    as_entries = JS.global[:Object].entries(value)
    return(
      Hash[
        Array.new(as_entries[:length].to_i) do
          [as_entries[_1][0].to_s, type(as_entries[_1][1], helpers)]
        end
      ]
    )
  end

  value
end

import type Asset from "#asset/Asset";
import client_app_asset from "#client-app-asset";
import test from "@rcompat/test";

function asset(src?: string): Asset {
  return {
    code: "",
    partition: "default",
    inline: false,
    integrity: "",
    src,
    type: "script",
  };
}

test.case("matches app entrypoint assets", assert => {
  assert(client_app_asset(asset("/app.js"))).true();
  assert(client_app_asset(asset("/app-ABC123.js"))).true();
  assert(client_app_asset(asset("/assets/app-abc123.js"))).true();
});

test.case("does not match non-app chunks containing app", assert => {
  assert(client_app_asset(asset("/catppuccin-frappe-ABC123.js"))).false();
  assert(client_app_asset(asset("/assets/my-app-ABC123.js"))).false();
  assert(client_app_asset(asset("/app-ABC123.css"))).false();
  assert(client_app_asset(asset(undefined))).false();
});

test.case("matches app entrypoint assets by partition", assert => {
  assert(client_app_asset(asset("/app.js"), "default")).true();
  assert(client_app_asset(asset("/app.js"), "protected")).false();
});

// The whole iOS host: a WKWebView in a SwiftUI window. It either points at a
// development server (--url) or serves the bundled static export through a
// custom scheme, so the app needs no server of its own.
// Kept as a string because the module is bundled into config/app.ts, where
// import.meta.dirname points at the project root and not at this package.
const source = `\
import SwiftUI
import WebKit

struct NativePage {
  let configuration: WKWebViewConfiguration
  let start: URL
  let inspectable: Bool
}

final class PageDelegate: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    print("[native] loaded \\(webView.url?.absoluteString ?? "")")
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    let address = webView.url?.absoluteString ?? ""

    print("[native] could not load \\(address): \\(error.localizedDescription)")
  }

  func webView(
    _ webView: WKWebView,
    didFail navigation: WKNavigation!,
    withError error: Error
  ) {
    print("[native] failed: \\(error.localizedDescription)")
  }
}

struct PageView: UIViewRepresentable {
  let page: NativePage

  func makeCoordinator() -> PageDelegate {
    PageDelegate()
  }

  func makeUIView(context: Context) -> WKWebView {
    let webView = WKWebView(frame: .zero, configuration: page.configuration)

    if #available(iOS 16.4, *), page.inspectable {
      webView.isInspectable = true
    }

    webView.navigationDelegate = context.coordinator
    webView.load(URLRequest(url: page.start))

    return webView
  }

  func updateUIView(_ webView: WKWebView, context: Context) {}
}

final class BundleHandler: NSObject, WKURLSchemeHandler {
  private let resources: URL
  private let navigation: [String: Any]

  init(resources: URL) {
    self.resources = resources
    self.navigation = BundleHandler.readNavigation(resources: resources)
  }

  static func readNavigation(resources: URL) -> [String: Any] {
    let file = resources.appendingPathComponent("primate-navigation.json")

    guard let data = try? Data(contentsOf: file),
      let json = try? JSONSerialization.jsonObject(with: data),
      let pages = json as? [String: Any] else {
      return [:]
    }

    return pages
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url,
      let path = url.path.removingPercentEncoding else {
      task.didFailWithError(URLError(.badURL))
      return
    }

    if let payload = navigation(for: task.request, path: path) {
      respond(task: task, url: url, status: 200,
        mime: "application/json", body: payload)
      return
    }

    guard let file = file(for: path),
      let body = try? Data(contentsOf: file) else {
      respond(task: task, url: url, status: 404,
        mime: "text/plain", body: Data("not found".utf8))
      return
    }

    respond(task: task, url: url, status: 200,
      mime: BundleHandler.mimeType(file.pathExtension), body: body)
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

  private func navigation(for request: URLRequest, path: String) -> Data? {
    let header = request.value(forHTTPHeaderField: "Primate-Navigation")

    guard header == "true" else {
      return nil
    }

    let trimmed = path.count > 1 && path.hasSuffix("/")
      ? String(path.dropLast())
      : path

    guard let page = navigation[path] ?? navigation[trimmed] else {
      return nil
    }

    return try? JSONSerialization.data(withJSONObject: page)
  }

  private func file(for path: String) -> URL? {
    let relative = path.hasPrefix("/") ? String(path.dropFirst()) : path

    guard !relative.split(separator: "/").contains("..") else {
      return nil
    }

    let candidates = relative.isEmpty || relative.hasSuffix("/")
      ? [relative + "index.html"]
      : [relative, relative + "/index.html"]

    for candidate in candidates {
      let url = resources.appendingPathComponent(candidate)

      if FileManager.default.fileExists(atPath: url.path) {
        return url
      }
    }

    return nil
  }

  private func respond(
    task: WKURLSchemeTask,
    url: URL,
    status: Int,
    mime: String,
    body: Data
  ) {
    let headers = [
      "Content-Type": mime,
      "Content-Length": String(body.count),
    ]

    guard let response = HTTPURLResponse(
      url: url,
      statusCode: status,
      httpVersion: "HTTP/1.1",
      headerFields: headers
    ) else {
      task.didFailWithError(URLError(.cannotParseResponse))
      return
    }

    task.didReceive(response)
    task.didReceive(body)
    task.didFinish()
  }

  static func mimeType(_ extensionName: String) -> String {
    switch extensionName.lowercased() {
    case "html":
      return "text/html; charset=utf-8"
    case "js", "mjs":
      return "text/javascript; charset=utf-8"
    case "css":
      return "text/css; charset=utf-8"
    case "json", "map":
      return "application/json"
    case "svg":
      return "image/svg+xml"
    case "png":
      return "image/png"
    case "jpg", "jpeg":
      return "image/jpeg"
    case "webp":
      return "image/webp"
    case "avif":
      return "image/avif"
    case "ico":
      return "image/x-icon"
    case "woff":
      return "font/woff"
    case "woff2":
      return "font/woff2"
    case "ttf":
      return "font/ttf"
    case "otf":
      return "font/otf"
    case "wasm":
      return "application/wasm"
    case "txt":
      return "text/plain; charset=utf-8"
    default:
      return "application/octet-stream"
    }
  }
}

enum Host {
  static func page(arguments: [String]) -> NativePage? {
    let inspectable = arguments.contains("--inspect")

    let address = argument("--url", in: arguments)

    if let address, let url = URL(string: address) {
      return NativePage(
        configuration: WKWebViewConfiguration(),
        start: url,
        inspectable: inspectable
      )
    }

    let resources = Bundle.main.bundleURL.appendingPathComponent("static")

    guard FileManager.default.fileExists(atPath: resources.path),
      let start = URL(string: "primate://app/") else {
      return nil
    }

    let configuration = WKWebViewConfiguration()
    configuration.setURLSchemeHandler(
      BundleHandler(resources: resources),
      forURLScheme: "primate"
    )

    return NativePage(
      configuration: configuration,
      start: start,
      inspectable: inspectable
    )
  }

  static func argument(_ flag: String, in arguments: [String]) -> String? {
    guard let flagIndex = arguments.firstIndex(of: flag),
      flagIndex + 1 < arguments.count else {
      return nil
    }

    return arguments[flagIndex + 1]
  }
}

@main
struct NativeHost: App {
  private let page = Host.page(arguments: CommandLine.arguments)

  var body: some Scene {
    WindowGroup {
      if let page {
        PageView(page: page)
      } else {
        Text("the native host found neither a --url nor a static export")
      }
    }
  }
}
`;

export default source;

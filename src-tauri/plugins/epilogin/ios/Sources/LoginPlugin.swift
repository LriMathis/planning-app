// Sign-in to my.epitech.eu on iOS (called from src-tauri/src/login.rs), like LoginPlugin.kt.
//
// The site loads in a WKWebView made here, never in the app's Tauri WebView: it gets no script
// message handler, so my.epitech.eu has no way to reach the app's IPC. The script given by Rust
// waits for the site's tokens and navigates to a sentinel URL on a reserved host; the navigation
// delegate cancels that navigation and hands the URL back to Rust, which writes tokens.json.
// Nothing here logs the URL or the tokens.

import Tauri
import UIKit
import WebKit

private let site = URL(string: "https://my.epitech.eu")!

/// Hosts whose cookies and storage make up the Microsoft and my.epitech.eu session.
private let sessionDomains = ["epitech.eu", "microsoftonline.com", "live.com", "microsoft.com", "msauth.net", "msftauth.net"]

struct SignInArgs: Decodable {
  let visible: Bool
  let script: String
  let sentinelHost: String
  let timeoutMs: Double?
}

class LoginPlugin: Plugin {
  private var session: Session?

  /// One sign-in: its WebView, where it is shown, and the call waiting for it.
  private class Session: NSObject, WKNavigationDelegate, WKUIDelegate {
    let invoke: Invoke
    let webView: WKWebView
    let sentinelHost: String
    var controller: UIViewController?
    var done = false
    var timeout: DispatchWorkItem?
    var onEnd: (() -> Void)?

    init(invoke: Invoke, webView: WKWebView, sentinelHost: String) {
      self.invoke = invoke
      self.webView = webView
      self.sentinelHost = sentinelHost
    }

    func end(url: String?, error: String?) {
      if done { return }
      done = true
      timeout?.cancel()
      if let url = url {
        invoke.resolve(["url": url])
      } else {
        invoke.reject(error ?? "Connexion interrompue.")
      }
      webView.stopLoading()
      webView.navigationDelegate = nil
      webView.uiDelegate = nil
      if let controller = controller {
        controller.dismiss(animated: true)
      } else {
        webView.removeFromSuperview()
      }
      onEnd?()
    }

    @objc func cancel() {
      end(url: nil, error: "Connexion annulée.")
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
      decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
      if let url = navigationAction.request.url, url.host == sentinelHost {
        decisionHandler(.cancel)
        end(url: url.absoluteString, error: nil)
        return
      }
      decisionHandler(.allow)
    }

    // A page that asks for a new window (target=_blank, window.open) opens in this one.
    func webView(
      _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
      for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
      if navigationAction.targetFrame == nil {
        webView.load(navigationAction.request)
      }
      return nil
    }
  }

  @objc public func signIn(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SignInArgs.self)
    if args.script.isEmpty || args.sentinelHost.isEmpty {
      invoke.reject("Connexion : paramètres manquants.")
      return
    }
    DispatchQueue.main.async {
      self.start(invoke, args)
    }
  }

  private func start(_ invoke: Invoke, _ args: SignInArgs) {
    // A new sign-in replaces one still running (Rust lets only one through at a time).
    session?.end(url: nil, error: "Connexion remplacée.")

    guard let host = manager.viewController else {
      invoke.reject("Connexion indisponible.")
      return
    }

    let config = WKWebViewConfiguration()
    // The default store keeps Microsoft's cookies between sign-ins: the hidden renewal needs them.
    config.websiteDataStore = .default()
    config.applicationNameForUserAgent = "Version/17.0 Mobile/15E148 Safari/604.1"
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    // The site's own pages only (the script checks the origin too).
    config.userContentController.addUserScript(
      WKUserScript(source: args.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))

    let webView = WKWebView(frame: .zero, configuration: config)
    let s = Session(invoke: invoke, webView: webView, sentinelHost: args.sentinelHost)
    webView.navigationDelegate = s
    webView.uiDelegate = s
    s.onEnd = { [weak self, weak s] in
      if let self = self, self.session === s { self.session = nil }
    }
    session = s

    if args.visible {
      let page = UIViewController()
      page.title = "Connexion myEpitech"
      page.view = webView
      page.navigationItem.rightBarButtonItem = UIBarButtonItem(
        title: "Annuler", style: .plain, target: s, action: #selector(Session.cancel))
      let nav = UINavigationController(rootViewController: page)
      // Full screen: no swipe-down dismissal that would bypass "Annuler".
      nav.modalPresentationStyle = .fullScreen
      s.controller = nav
      var top = host
      while let presented = top.presentedViewController { top = presented }
      top.present(nav, animated: true)
    } else {
      // Unseen renewal: the WebView stays in the view tree (a detached one may not run its timers)
      // but takes one point and is invisible to the user and to VoiceOver.
      webView.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
      webView.alpha = 0.01
      webView.isUserInteractionEnabled = false
      webView.accessibilityElementsHidden = true
      host.view.addSubview(webView)
    }

    let timeout = DispatchWorkItem { [weak s] in
      s?.end(url: nil, error: "Connexion trop longue, abandonnée.")
    }
    s.timeout = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + (args.timeoutMs ?? 600_000) / 1000, execute: timeout)
    webView.load(URLRequest(url: site))
  }

  /// "Se déconnecter": forgets the Microsoft session and the site's storage.
  @objc public func signOut(_ invoke: Invoke) {
    DispatchQueue.main.async {
      self.session?.end(url: nil, error: "Connexion annulée.")
      let store = WKWebsiteDataStore.default()
      let types = WKWebsiteDataStore.allWebsiteDataTypes()
      store.fetchDataRecords(ofTypes: types) { records in
        let ours = records.filter { record in
          sessionDomains.contains { record.displayName == $0 || record.displayName.hasSuffix("." + $0) }
        }
        store.removeData(ofTypes: types, for: ours) {
          invoke.resolve()
        }
      }
    }
  }
}

@_cdecl("init_plugin_epilogin")
public func initPlugin() -> Plugin {
  return LoginPlugin()
}

import UIKit
import WebKit

/// Mở web bán hàng HV Plastics toàn màn hình. Web gọi window.webkit.messageHandlers.hvprint.postMessage(...)
/// để in: app gửi lệnh thẳng tới máy in IP trong WiFi của cửa hàng (không cần Cầu nối in).
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate,
                                WKScriptMessageHandlerWithReply, WKDownloadDelegate {
    private var webView: WKWebView!
    private let printer = RawPrinter()
    private var downloads: [ObjectIdentifier: URL] = [:]

    private var homeURL: URL {
        let raw = (Bundle.main.object(forInfoDictionaryKey: "HVServerURL") as? String) ?? ""
        return URL(string: raw.trimmingCharacters(in: .whitespaces)) ?? URL(string: "https://hv-plastics-store.onrender.com")!
    }

    override func loadView() {
        let content = WKUserContentController()
        content.addScriptMessageHandler(self, contentWorld: .page, name: "hvprint")
        content.addUserScript(WKUserScript(source: "window.HVNativePrinter = { version: 1, platform: 'ios' };",
                                           injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let config = WKWebViewConfiguration()
        config.userContentController = content
        config.websiteDataStore = .default()
        config.applicationNameForUserAgent = "HVPlasticsApp/1.0"

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        // Web tự chừa tai thỏ / thanh vuốt bằng env(safe-area-inset-*).
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.backgroundColor = .systemBackground
        webView.isOpaque = false
        view = webView
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.load(URLRequest(url: homeURL))
    }

    // MARK: - In

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any] else {
            return replyHandler(nil, "Lệnh in không hợp lệ.")
        }
        let host = body["host"] as? String ?? ""
        let port = (body["port"] as? NSNumber)?.intValue ?? 9100
        let base64 = body["data"] as? String ?? ""
        guard let data = Data(base64Encoded: base64) else {
            return replyHandler(nil, "Dữ liệu in bị lỗi.")
        }
        printer.send(host: host, port: port, data: data) { error in
            DispatchQueue.main.async {
                if let error = error { replyHandler(nil, error) } else { replyHandler(true, nil) }
            }
        }
    }

    // MARK: - Điều hướng

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 preferences: WKWebpagePreferences,
                 decisionHandler: @escaping (WKNavigationActionPolicy, WKWebpagePreferences) -> Void) {
        if navigationAction.shouldPerformDownload {
            return decisionHandler(.download, preferences)
        }
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(),
           !["http", "https", "about", "blob", "data"].contains(scheme) {
            // tel:, zalo:, mailto: … mở bằng app tương ứng.
            UIApplication.shared.open(url)
            return decisionHandler(.cancel, preferences)
        }
        decisionHandler(.allow, preferences)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        if disposition.contains("attachment") || !navigationResponse.canShowMIMEType {
            return decisionHandler(.download)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showOffline(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showOffline(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    private func showOffline(_ error: Error) {
        let ns = error as NSError
        if ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return } // chuyển sang tải file
        let url = homeURL.absoluteString
        let html = """
        <!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>body{font:16px -apple-system,sans-serif;margin:0;min-height:100vh;display:flex;flex-direction:column;
        align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box;color:#222}
        a{display:inline-block;margin-top:18px;padding:12px 28px;border-radius:10px;background:#111;color:#fff;text-decoration:none;font-weight:600}
        @media (prefers-color-scheme: dark){body{background:#111;color:#eee}a{background:#eee;color:#111}}</style></head>
        <body><b>Không mở được trang bán hàng</b>
        <p>Kiểm tra iPhone đã có mạng. Máy chủ có thể đang khởi động, chờ khoảng 1 phút rồi thử lại.</p>
        <a href="\(url)">Thử lại</a></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // MARK: - Hộp thoại JavaScript, cửa sổ mới

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Hủy", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // Link mở tab mới: mở ngay trong app.
        if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
        return nil
    }

    // MARK: - Tải file (Excel, ảnh bảng kê…) → bảng chia sẻ của iPhone

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let name = suggestedFilename.isEmpty ? "tai-ve" : suggestedFilename
        let url = dir.appendingPathComponent(name)
        downloads[ObjectIdentifier(download)] = url
        completionHandler(url)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        share.popoverPresentationController?.sourceView = view
        share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        present(share, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeValue(forKey: ObjectIdentifier(download))
        let alert = UIAlertController(title: "Không tải được file", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}

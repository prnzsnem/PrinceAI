import AppKit
import WebKit
import AVFoundation

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var web: WKWebView!
    let local = URL(string:"http://localhost:3000")!
    func applicationDidFinishLaunching(_ notification: Notification) {
        let cfg = WKWebViewConfiguration()
        web = WKWebView(frame:.zero,configuration:cfg)
        web.navigationDelegate=self
        web.uiDelegate=self
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1200,height:820),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="PrinceAI"
        window.minSize=NSSize(width:650,height:500)
        window.contentView=web
        window.center()
        window.makeKeyAndOrderFront(nil)
        web.load(URLRequest(url:local))
        NSApp.activate(ignoringOtherApps:true)
    }
    func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        guard let url=navigationAction.request.url,url.host=="localhost" || url.host=="127.0.0.1",url.port==3000,url.scheme=="http" else {decisionHandler(.cancel);return}
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.prompt)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
}
let app=NSApplication.shared
let delegate=AppDelegate()
app.delegate=delegate
app.setActivationPolicy(.regular)
let menu=NSMenu()
let appItem=NSMenuItem()
menu.addItem(appItem)
let sub=NSMenu()
sub.addItem(withTitle:"Quit PrinceAI",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
appItem.submenu=sub
app.mainMenu=menu
app.run()

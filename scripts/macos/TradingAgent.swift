import AppKit
import Foundation

// Desktop owner for a local workbench. API credentials never enter this process.
// Only an unauthenticated loopback origin can come back from the launcher.
final class Desk: NSObject, NSApplicationDelegate {
    let child = Process()
    let pipe = Pipe()
    var address: URL?
    var quitting = false
    private let status = NSTextField(wrappingLabelWithString: "正在启动本机研究工作台…")
    private var window: NSWindow!
    private let reopen = NSButton(title: "在 Chrome 中打开", target: nil, action: nil)
    private let alerts = Bundle.main.object(forInfoDictionaryKey: "TradingAlertDemo") as? Bool == true
    private let paper = Bundle.main.object(forInfoDictionaryKey: "TradingPaper") as? Bool == true

    func applicationDidFinishLaunching(_ notification: Notification) {
        let title = alerts ? "trading agent · 通知测试" : paper ? "trading agent · IBKR PAPER" : "trading agent"
        let bar = NSMenu()
        let item = NSMenuItem()
        bar.addItem(item)
        let menu = NSMenu()
        menu.addItem(withTitle:"打开工作台", action:#selector(openDesk), keyEquivalent:"o")
        menu.addItem(withTitle:"退出 " + title, action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        item.submenu = menu
        NSApp.mainMenu = bar
        window = NSWindow(contentRect: NSRect(x:0,y:0,width:420,height:202),
                          styleMask:[.titled,.closable,.miniaturizable],backing:.buffered,defer:false)
        window.title = title
        window.isReleasedWhenClosed = false
        let heading = NSTextField(labelWithString:alerts ? "iPhone · 单条演示通知" : "DeepSeek Flash")
        heading.font = .systemFont(ofSize:22,weight:.semibold)
        heading.frame = NSRect(x:24,y:142,width:360,height:33)
        status.frame = NSRect(x:24,y:67,width:372,height:67)
        status.font = .systemFont(ofSize:14)
        let quit = NSButton(title:"退出工作台",target:NSApp,action:#selector(NSApplication.terminate(_:)))
        quit.frame = NSRect(x:277,y:17,width:120,height:36)
        reopen.target = self
        reopen.action = #selector(openDesk)
        reopen.frame = NSRect(x:18,y:17,width:184,height:36)
        reopen.isEnabled = false
        for view in [heading,status,reopen,quit] { window.contentView?.addSubview(view) }
        window.center()
        window.makeKeyAndOrderFront(nil)
        let home = FileManager.default.homeDirectoryForCurrentUser
        guard let folder = Bundle.main.object(forInfoDictionaryKey:"TradingRoot") as? String,
              let node = Bundle.main.object(forInfoDictionaryKey:"TradingNode") as? String,
              FileManager.default.isExecutableFile(atPath:node),
              FileManager.default.fileExists(atPath:folder + "/apps/web/dist/index.html") else {
            status.stringValue = "请检查 Node.js 和项目位置，并在项目目录运行 npm run build:web。"
            return
        }
        child.currentDirectoryURL = URL(fileURLWithPath:folder,isDirectory:true)
        child.executableURL = URL(fileURLWithPath:node)
        child.arguments = alerts ? ["scripts/phone-alert-demo.mjs","--open"] : ["scripts/deepseek-workbench.mjs","--keychain","--open"] + (paper ? ["--paper"]:[])
        var env = ["HOME":home.path,"LANG":"zh_CN.UTF-8","PATH":"/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"]
        let cert = home.appendingPathComponent("Applications/IBKR Client Portal Gateway/root/local-ibkr-2026.pem")
        if paper && FileManager.default.fileExists(atPath:cert.path) { env["NODE_EXTRA_CA_CERTS"]=cert.path }
        child.environment = env
        child.standardInput = FileHandle.nullDevice
        child.standardOutput = pipe
        child.standardError = FileHandle.nullDevice
        pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data=handle.availableData
            if data.isEmpty {handle.readabilityHandler=nil;return}
            guard let line=String(data:data,encoding:.utf8)?.components(separatedBy:"\n").first,
                  line.hasPrefix("DESK "),let port=UInt16(line.dropFirst(5)),port>0,
                  let address=URL(string:"http://127.0.0.1:\(port)/") else {return}
            DispatchQueue.main.async {
                guard let self=self, self.child.isRunning else {return}
                self.address=address
                self.reopen.isEnabled=true
                self.status.stringValue=self.alerts ? "隔离收件箱已打开。只含演示文字。需要你配对并亲自确认才会发送，1 小时后自动结束。" : self.paper ?
                  "PAPER 工作台正在运行。提交、改单和撤单均需在界面逐次确认。退出会停止本机服务。" :
                  "工作台正在运行。提问时才调用模型。此入口未连接券商。关闭窗口后，点击 Dock 图标可以重新打开。"
                self.window.orderOut(nil)
            }
        }
        child.terminationHandler = { [weak self] _ in DispatchQueue.main.async {
            guard let self=self else {return}
            self.pipe.fileHandleForReading.readabilityHandler=nil
            if self.quitting { NSApp.reply(toApplicationShouldTerminate:true);return }
            self.reopen.isEnabled=false
            self.status.stringValue=self.paper ?
             "请核对本机 Gateway 登录、唯一 PAPER 账户、DeepSeek 钥匙串和 Chrome，再退出重开。" :
             "请核对 DeepSeek 钥匙串和 Chrome 是否可用，以及工作台是否已在其他窗口启动，再退出重开。"
            self.window.makeKeyAndOrderFront(nil)
        }}
        do {try child.run()} catch {status.stringValue="未能启动。请检查本机 Node.js 和项目安装位置。"}
    }
    @objc func openDesk() {
        guard let address=address, child.isRunning,
              let chrome=NSWorkspace.shared.urlForApplication(withBundleIdentifier:"com.google.Chrome") else {return}
        NSWorkspace.shared.open([address],withApplicationAt:chrome,configuration:NSWorkspace.OpenConfiguration())
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
        guard child.isRunning else {return .terminateNow}
        if !quitting {quitting=true;child.interrupt()}
        return .terminateLater
    }
}
let app=NSApplication.shared
let desk=Desk()
app.setActivationPolicy(.regular)
app.delegate=desk
app.run()

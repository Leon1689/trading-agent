import AppKit
import SwiftUI

enum DeskMode: String, CaseIterable, Identifiable {
    case read = "READ_ONLY", original = "RECHECK", orders = "ORDERS"
    var id: Self { self }
    var label: String {
        switch self {
        case .read: return "只读工作台"
        case .original: return "复查原单"
        case .orders: return "模拟订单"
        }
    }
    var detail: String {
        switch self {
        case .read: return "在 Chrome 查看现金、持仓、委托和成交。临时工作台关闭后清除本次记录，不启用交易。"
        case .original: return "只读查询本机唯一原单的委托和近期成交。查不到时仍需对账，切勿重复提交。"
        case .orders: return "沿用该模拟账户的本机记录。先核对账户和权限，再进入收件箱。交易和警告答复均需逐笔人工确认。"
        }
    }
    var action: String {
        switch self {
        case .read: return "打开只读工作台"
        case .original: return "仅复查这一次"
        case .orders: return "核对本次权限…"
        }
    }
}

// Created afresh for each launch. Monetary inputs stay in a private pipe, outside arguments and logs.
struct DeskOptions {
    var mode = DeskMode.read
    var port = "5001"
    var amend = false
    var conversion = false
    var target = ""
    var cap = ""
    var fee = ""
    var cash = ""

    func request() throws -> Data {
        var payload: [String: Any] = ["mode": mode.rawValue, "port": port]
        if mode == .orders {
            payload["authorizeSelectedPaper"] = true
            payload["allowPriceChange"] = amend
            if conversion {
                payload["conversion"] = [
                    "authorizeUsdConversion": true, "target": target,
                    "maxDailyDebit": cap, "feeReserve": fee, "keepCash": cash
                ] as [String: Any]
            }
        }
        var bytes = try JSONSerialization.data(withJSONObject: payload)
        guard bytes.count <= 2048 else { throw CocoaError(.fileWriteUnknown) }
        bytes.append(10)
        return bytes
    }
}

private struct DeskEvent: Decodable {
    let kind: String
    var message: String?
    var port: String?
}

@MainActor
final class PaperDesk: ObservableObject {
    @Published var options = DeskOptions()
    @Published var status = ""
    @Published var report = ""
    @Published private(set) var busy = false
    @Published private(set) var address: URL?
    private var worker: Process?
    private var writer: FileHandle?
    private var awaitingReview = false
    private var quitting = false
    private var stopping = false
    private var finished = false

    func select(_ mode: DeskMode) {
        guard !busy, options.mode != mode else { return }
        report = ""
        status = ""
        options = DeskOptions(mode: mode, port: options.port)
    }

    func start() {
        guard worker == nil else { return }
        status = ""
        report = ""
        if options.mode == .orders && options.conversion &&
            [options.target, options.cap, options.fee, options.cash].contains(where: { $0.isEmpty }) {
            status = "请选择换入币种，填写额度、费用预留和保留现金。"
            return
        }
        let home = FileManager.default.homeDirectoryForCurrentUser
        guard let folder = Bundle.main.object(forInfoDictionaryKey: "TradingRoot") as? String,
              let node = Bundle.main.object(forInfoDictionaryKey: "TradingNode") as? String,
              FileManager.default.isExecutableFile(atPath: node),
              FileManager.default.fileExists(atPath: folder + "/scripts/ibkr-desktop.mjs"),
              options.mode == .original || FileManager.default.fileExists(atPath: folder + "/apps/web/dist/index.html") else {
            status = "请检查 Node.js、项目位置和桌面构建。"
            return
        }
        let child = Process()
        let bytes: Data
        do { bytes = try options.request() }
        catch { status = "请缩短输入后重试。"; return }
        child.executableURL = URL(fileURLWithPath: node)
        child.currentDirectoryURL = URL(fileURLWithPath: folder, isDirectory: true)
        child.arguments = ["scripts/ibkr-desktop.mjs"]
        var env = ["HOME": home.path, "LANG": "zh_CN.UTF-8", "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"]
        let cert = home.appendingPathComponent("Applications/IBKR Client Portal Gateway/root/local-ibkr-2026.pem")
        if FileManager.default.fileExists(atPath: cert.path) { env["NODE_EXTRA_CA_CERTS"] = cert.path }
        child.environment = env
        startChild(child, bytes)
    }

    func startChild(_ child: Process, _ bytes: Data) {
        guard worker == nil else { return }
        let input = Pipe(), output = Pipe()
        child.standardInput = input
        child.standardOutput = output
        child.standardError = FileHandle.nullDevice
        do { try child.run() }
        catch { status = "未能启动本机工作台。请检查项目安装。"; return }
        worker = child
        writer = input.fileHandleForWriting
        busy = true
        finished = false
        stopping = false
        awaitingReview = options.mode == .orders
        status = "正在核对本机 PAPER 会话，请稍候…"
        Self.receive(output.fileHandleForReading, from: child, owner: self)
        do { try writer?.write(contentsOf: bytes) }
        catch { stop() }
    }

    // Drain complete UTF-8 lines before handling termination. A report can span several pipe reads.
    private nonisolated static func receive(_ pipe: FileHandle, from child: Process, owner: PaperDesk) {
        DispatchQueue.global(qos: .userInitiated).async {
            var buffer = Data()
            while true {
                let next = pipe.availableData
                if next.isEmpty { break }
                buffer.append(next)
                if buffer.count > 32768 {
                    DispatchQueue.main.async { owner.stop() }
                    break
                }
                while let cut = buffer.firstIndex(of: 10) {
                    let line = Data(buffer[..<cut])
                    buffer.removeSubrange(...cut)
                    DispatchQueue.main.async { owner.handle(line, from: child) }
                }
            }
            child.waitUntilExit()
            DispatchQueue.main.async { owner.didExit(child) }
        }
    }

    private func handle(_ line: Data, from child: Process) {
        guard worker === child, !stopping, !finished else { return }
        guard let event = try? JSONDecoder().decode(DeskEvent.self, from: line) else { stop(); return }
        switch event.kind {
        case "REVIEW":
            guard awaitingReview, let summary = event.message, child.isRunning else { stop(); return }
            awaitingReview = false
            let alert = NSAlert()
            alert.messageText = "核对这次模拟工作台权限"
            alert.informativeText = summary
            alert.addButton(withTitle: "取消")
            alert.addButton(withTitle: "打开模拟工作台")
            let accepted = alert.runModal() == .alertSecondButtonReturn
            guard self.worker === child, child.isRunning, !stopping else { return }
            do {
                try writer?.write(contentsOf: Data((accepted ? "OPEN_PAPER_DESK\n" : "CANCEL\n").utf8))
                if !accepted { finished = true }
                status = accepted ? "正在再次核对完整模拟账户与当前会话…" : "已取消启动。"
            } catch { stop() }
        case "DESK":
            guard !awaitingReview, options.mode != .original, let raw = event.port,
                  let port = UInt16(raw), port > 0, String(port) == raw,
                  let endpoint = URL(string: "http://127.0.0.1:\(port)/") else { stop(); return }
            address = endpoint
            status = options.mode == .read ? "只读工作台已打开。停止后清除本次临时记录。" :
                "模拟工作台已打开。退出或停止本机服务不会撤单。"
        case "REPORT":
            guard options.mode == .original, let text = event.message else { stop(); return }
            report = text
            finished = true
            status = "本次只读复查已结束。"
        case "FAILURE":
            finished = true
            status = event.message ?? "未能完成，请检查本机 Gateway。"
        default: stop()
        }
    }

    private func didExit(_ child: Process) {
        guard worker === child else { return }
        if stopping || !finished {
            status = stopping ? "已停止。本机不会自动重连。" : "工作台已退出，请核对本机服务。"
        }
        worker = nil
        try? writer?.close()
        writer = nil
        busy = false
        address = nil
        // A previous attempt cannot silently grant capabilities on a subsequent start.
        options = DeskOptions(mode: options.mode, port: options.port)
        if quitting { NSApp.reply(toApplicationShouldTerminate: true) }
    }

    func stop() {
        guard let child = worker, !stopping else { return }
        stopping = true
        address = nil
        status = "正在停止本机服务…"
        try? writer?.close()
        writer = nil
        if child.isRunning { child.interrupt() }
    }

    func terminate() -> NSApplication.TerminateReply {
        guard worker != nil else { return .terminateNow }
        quitting = true
        stop()
        return .terminateLater
    }

    func loginHelp() {
        guard !busy else { return }
        let script = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Applications/IBKR Client Portal Gateway/启动网关.command")
        let installed = FileManager.default.fileExists(atPath: script.path)
        let first = installed
            ? "1. 若网关尚未运行，可先在访达中找到「启动网关.command」，核对后自行打开。"
            : "1. 先在本机启动 IBKR Client Portal Gateway，核对它使用的 HTTPS 端口。"
        let alert = NSAlert()
        alert.messageText = "先在本机登录 IBKR 模拟账户"
        alert.informativeText = [
            first,
            "2. 在同一台 Mac 的浏览器中打开网关提供的本机网址。核实证书，在官方页面选择 Paper Trading 并登录。若出现其他会话提示，先停下核对。",
            "3. 回到这里填入相同端口，先选「只读工作台」。单独登录 TWS 或手机不能替代网关登录。",
            "此窗口不会启动网关、填写密码或接管会话。"
        ].joined(separator: "\n\n")
        alert.addButton(withTitle: "知道了")
        if installed { alert.addButton(withTitle: "在访达中显示启动文件") }
        if alert.runModal() == .alertSecondButtonReturn && installed {
            NSWorkspace.shared.activateFileViewerSelecting([script])
        }
    }

    func reopen() {
        guard let url = address, worker?.isRunning == true,
              let chrome = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.google.Chrome") else { return }
        status = "仅恢复仍有效的浏览器会话。如已退出或过期，请先停止，再重新启动并核对权限。停止不会撤单。"
        NSWorkspace.shared.open([url], withApplicationAt: chrome, configuration: NSWorkspace.OpenConfiguration())
    }
}

struct DeskView: View {
    @ObservedObject var desk: PaperDesk
    private var orderMode: Bool { desk.options.mode == .orders }
    private func amount(_ label: String, _ binding: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label).font(.callout)
            TextField("美元", text: binding).textFieldStyle(.roundedBorder).accessibilityLabel(label)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .center) {
                Image(systemName: "chart.bar.xaxis").font(.system(size: 25, weight: .medium)).foregroundStyle(.blue)
                Text("IBKR 模拟账户").font(.title.bold())
                Spacer()
                Label("实盘关闭", systemImage: "lock.fill").font(.callout).foregroundStyle(.secondary)
            }
            VStack(alignment: .leading, spacing: 12) {
                Picker("操作", selection: Binding(get: { desk.options.mode }, set: { desk.select($0) })) {
                    ForEach(DeskMode.allCases) { mode in Text(mode.label).tag(mode) }
                }.labelsHidden().pickerStyle(.segmented)
                Text(desk.options.mode.detail).font(.body).fixedSize(horizontal: false, vertical: true)
                HStack {
                    Text("本机 Gateway 端口")
                    TextField("端口", text: $desk.options.port).frame(width: 75).textFieldStyle(.roundedBorder)
                    Spacer()
                    Text("请先登录 PAPER，勿接管其他会话").foregroundStyle(.secondary).font(.callout)
                }
                if orderMode {
                    Divider()
                    HStack(spacing: 22) {
                        Toggle("本次允许改价", isOn: $desk.options.amend)
                        Toggle("本次允许美元换汇", isOn: $desk.options.conversion)
                    }
                    if desk.options.conversion {
                        HStack {
                            Picker("换入币种", selection: $desk.options.target) {
                                Text("请选择").tag("")
                                ForEach(["EUR", "GBP", "AUD", "NZD"], id: \.self) { Text($0) }
                            }.frame(width: 174)
                            Spacer()
                            Text("以下均为美元，最多两位小数").foregroundStyle(.secondary)
                        }
                        HStack(spacing: 12) {
                            amount("滚动 24 小时上限", $desk.options.cap)
                            amount("每笔费用预留", $desk.options.fee)
                            amount("保留现金", $desk.options.cash)
                        }
                    }
                }
            }.disabled(desk.busy)
            if !desk.report.isEmpty {
                ScrollView {
                    Text(desk.report).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                }.padding(10).background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
            }
            Spacer(minLength: 0)
            HStack(spacing: 10) {
                if desk.busy && desk.address == nil { ProgressView().controlSize(.small) }
                Text(desk.status.isEmpty ? "仅连接本机。无需模型或手机。打开此窗口不会读取账户。" : desk.status)
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Divider()
            HStack {
                Button("退出") { NSApp.terminate(nil) }.keyboardShortcut("q")
                if !desk.busy {
                    Button("登录指引") { desk.loginHelp() }
                }
                Spacer()
                if desk.busy {
                    Button("停止") { desk.stop() }
                    if desk.address != nil {
                        Button("重开已登录的页面") { desk.reopen() }
                            .help("仅恢复有效会话。已退出或过期时，请停止并重新启动工作台。")
                    }
                } else {
                    if !desk.report.isEmpty {
                        Button("清除结果") { desk.report = ""; desk.status = "" }
                    }
                    Button(desk.options.mode.action) { desk.start() }.buttonStyle(.borderedProminent)
                }
            }
        }
        .padding(24)
        .frame(width: 560, height: desk.options.mode == .original || (orderMode && desk.options.conversion)
            ? 498 : (orderMode ? 380 : 336), alignment: .topLeading)
        .background(Color(nsColor: .windowBackgroundColor))

    }
}

#if !DESK_TEST
@main
@MainActor
struct PaperApp: App {
    @NSApplicationDelegateAdaptor(DeskDelegate.self) var delegate
    var body: some Scene {
        Window("trading agent · IBKR", id: "ibkr") { DeskView(desk: delegate.desk) }
            .windowResizability(.contentSize)
            .commands { CommandGroup(replacing: .newItem) {} }
    }
}

@MainActor
final class DeskDelegate: NSObject, NSApplicationDelegate {
    let desk = PaperDesk()
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply { desk.terminate() }
}
#endif

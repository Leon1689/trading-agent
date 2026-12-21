// Offline. Run with -D DESK_TEST alongside IBKRDesk.swift. Never starts the launcher.
import AppKit
import SwiftUI

@main
@MainActor
struct DeskTests {
    static func decoded(_ options: DeskOptions) throws -> [String: Any] {
        let data = try options.request()
        precondition(data.last == 10 && data.filter { $0 == 10 }.count == 1)
        return try JSONSerialization.jsonObject(with: data) as! [String: Any]
    }
    // The other end of each pipe is another copy of this test binary, never the broker.
    static func stub(_ scenario: String) throws {
        let input = try JSONSerialization.jsonObject(with: Data((readLine() ?? "").utf8)) as! [String: Any]
        let output = FileHandle.standardOutput
        if scenario == "split" {
            precondition(input["mode"] as? String == "RECHECK")
            let data = Data("{\"kind\":\"REPORT\",\"message\":\"仅供测试 · 仍待核对\"}\n".utf8)
            let cut = data.firstIndex(where: { $0 > 127 })! + 1
            try output.write(contentsOf: data.prefix(cut))
            Thread.sleep(forTimeInterval: 0.03)
            try output.write(contentsOf: data.dropFirst(cut))
        } else if scenario == "failure" {
            try output.write(contentsOf: Data("{\"kind\":\"FAILURE\",\"message\":\"合成错误\"}\n".utf8))
        } else {
            try output.write(contentsOf: Data("{\"kind\":\"DESK\",\"port\":\"31001\"}\n".utf8))
            _ = readLine()
        }
    }

    static func waitFor(_ ready: () -> Bool) {
        let deadline = Date().addingTimeInterval(10)
        while !ready() && Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.01))
        }
        precondition(ready(), "Synthetic desktop timed out")
    }

    static func checkPipes() throws {
        let desk = PaperDesk()
        for (scenario, mode) in [("split", DeskMode.original), ("failure", .orders), ("unreviewed", .orders), ("opened", .read)] {
            desk.select(mode)
            if mode == .orders { desk.options.amend = true }
            let child = Process()
            child.executableURL = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
            child.arguments = ["--fixture", scenario]
            child.environment = ["LANG": "en_US.UTF-8"]
            try desk.startChild(child, desk.options.request())
            precondition(desk.busy, "Could not launch the local synthetic child")
            if scenario == "opened" {
                waitFor { desk.address != nil || !desk.busy }
                precondition(desk.address?.absoluteString == "http://127.0.0.1:31001/")
                desk.stop()
            }
            waitFor { !desk.busy }
            precondition(desk.address == nil && !desk.options.amend)
            if scenario == "split" { precondition(desk.report == "仅供测试 · 仍待核对") }
            if scenario == "failure" { precondition(desk.status == "合成错误" && desk.report.isEmpty) }
            if scenario == "unreviewed" || scenario == "opened" { precondition(desk.status.hasPrefix("已停止")) }
        }
    }

    static func main() throws {
        if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--fixture" {
            try stub(CommandLine.arguments[2])
            return
        }
        try checkPipes()
        print("Four synthetic child lifecycles passed.")
        var options = DeskOptions()
        let first = try decoded(options)
        precondition(first as? [String: String] == ["port": "5001", "mode": "READ_ONLY"])
        options.mode = .orders
        let plain = try decoded(options)
        precondition(plain["allowPriceChange"] as? Bool == false && plain["conversion"] == nil)
        options.amend = true
        options.conversion = true
        precondition(options.target.isEmpty && options.cap.isEmpty && options.fee.isEmpty && options.cash.isEmpty)
        options.target = "EUR"
        options.cap = "100.02"
        options.fee = "0.11"
        options.cash = "0"
        let paper = try decoded(options)
        precondition(paper["authorizeSelectedPaper"] as? Bool == true && paper["allowPriceChange"] as? Bool == true)
        let fx = paper["conversion"] as! [String: Any]
        precondition(fx["authorizeUsdConversion"] as? Bool == true && fx["maxDailyDebit"] as? String == options.cap)
        precondition(fx["feeReserve"] as? String == options.fee && fx["keepCash"] as? String == options.cash)
        precondition(fx["target"] as? String == "EUR")
        for mode in [DeskMode.read, DeskMode.original] {
            options.mode = mode
            let payload = try decoded(options)
            precondition(payload as? [String: String] == ["mode": mode.rawValue, "port": options.port])
        }
        options.port = String(repeating: "0", count: 2048)
        precondition((try? options.request()) == nil)
        print("Desktop request checks passed. No network or workbench started.")
        if CommandLine.arguments.count == 2 {
            let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
            _ = NSApplication.shared
            NSApp.appearance = NSAppearance(named: .aqua)
            for mode in DeskMode.allCases {
                let desk = PaperDesk()
                desk.options.mode = mode
                desk.options.conversion = mode == .orders
                if mode == .original {
                    desk.report = "仅供界面测试 · 合成示例\n本次列表未查到原单，当前状态未知。\n近期成交未匹配原单，不能据此断定未成交。\n只读查询不会下单、改价或撤单。请勿重复提交。"
                    desk.status = "本次只读复查已结束。"
                }
                precondition(!desk.busy && desk.address == nil)
                let view = NSHostingView(rootView: DeskView(desk: desk))
                view.frame = NSRect(origin: .zero, size: view.fittingSize)
                view.layoutSubtreeIfNeeded()
                let bounds = view.bounds
                precondition(bounds.width >= 500 && bounds.height >= 300)
                guard let rep = view.bitmapImageRepForCachingDisplay(in: bounds) else { fatalError("Render") }
                view.cacheDisplay(in: bounds, to: rep)
                let image = rep.representation(using: .png, properties: [:])!
                try image.write(to: folder.appendingPathComponent(mode.rawValue + ".png"), options: .withoutOverwriting)
            }
            print("Rendered three synthetic views.")
        }
    }
}

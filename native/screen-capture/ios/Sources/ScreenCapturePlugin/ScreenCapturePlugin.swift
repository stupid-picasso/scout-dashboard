import Foundation
import UIKit
import Capacitor

/// JS name `ScreenCapture`. Every method works (and the app opens) when capture is unavailable.
@objc(ScreenCapturePlugin)
public class ScreenCapturePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ScreenCapturePlugin"
    public let jsName = "ScreenCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showWindow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setDing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSpeak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFlag", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "crop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearReads", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyReads", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyLog", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearLog", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        // AppExtras.swift
        CAPPluginMethod(name: "filesList", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fileWrite", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fileRead", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fileDelete", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "folderPick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "folderForget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remindersSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openGame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "importPhotos", returnType: CAPPluginReturnPromise)
    ]

    // A CaptureEngine on iOS 27 and later; typed loosely because the class does not exist before that.
    var engine: AnyObject?
    // The delegate of the picker on screen, kept while it is open.
    var pickerDelegate: AnyObject?

    override public func load() {
        CaptureLog.shared.add("app launched, iOS \(UIDevice.current.systemVersion)")
    }

    @objc func start(_ call: CAPPluginCall) {
        let mode = call.getString("mode") ?? "details"
        let data = call.getString("data") ?? ""
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *) {
            DispatchQueue.main.async {
                let engine = (self.engine as? CaptureEngine) ?? CaptureEngine()
                self.engine = engine
                engine.hostView = self.bridge?.viewController?.view
                engine.present(mode: mode, data: data)
                call.resolve()
            }
            return
        }
        #endif
        CaptureLog.shared.add("start refused: screen capture needs iOS 27")
        call.reject("Screen capture needs iOS 27 or later")
    }

    /// The buzz after a save.
    @objc func haptic(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *), let engine = engine as? CaptureEngine {
            DispatchQueue.main.async {
                engine.stop()
                call.resolve()
            }
            return
        }
        #endif
        call.resolve()
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var result: [String: Any] = ["available": false, "state": "unavailable"]
            #if canImport(ScreenCaptureKit)
            if #available(iOS 27.0, *) {
                // Made here too, so that the reads of an earlier run are listed before any new capture.
                let engine = (self.engine as? CaptureEngine) ?? CaptureEngine()
                self.engine = engine
                result = engine.snapshot()
                result["available"] = true
                result["ding"] = Ding.on
                result["speak"] = Ding.speaks
            }
            #endif
            result["log"] = String(CaptureLog.shared.read().suffix(6000))
            call.resolve(result)
        }
    }

    @objc func showWindow(_ call: CAPPluginCall) {
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *), let engine = engine as? CaptureEngine {
            DispatchQueue.main.async {
                engine.showWindow()
                call.resolve()
            }
            return
        }
        #endif
        call.resolve()
    }

    @objc func setDing(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? true
        #if canImport(ScreenCaptureKit)
        Ding.on = on
        #endif
        call.resolve()
    }

    @objc func setSpeak(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? true
        #if canImport(ScreenCaptureKit)
        Ding.speaks = on
        #endif
        call.resolve()
    }

    @objc func setFlag(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        let flag = call.getString("flag") ?? ""
        let value = call.getString("value") ?? ""
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *), let engine = engine as? CaptureEngine {
            engine.setFlag(id: id, flag: flag, value: value) { call.resolve() }
            return
        }
        #endif
        call.resolve()
    }

    @objc func crop(_ call: CAPPluginCall) {
        var data = ""
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *) {
            data = CropStore.base64(call.getString("id") ?? "")
        }
        #endif
        call.resolve(["data": data])
    }

    @objc func clearReads(_ call: CAPPluginCall) {
        let keep = (call.getArray("keep") ?? []).compactMap { $0 as? String }
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *) {
            if let engine = engine as? CaptureEngine {
                engine.clearReads(keep: keep) { call.resolve() }
                return
            }
            CropStore.clear(keep: keep)
        }
        #endif
        call.resolve()
    }

    @objc func copyReads(_ call: CAPPluginCall) {
        var text = ""
        #if canImport(ScreenCaptureKit)
        if #available(iOS 27.0, *) {
            text = (engine as? CaptureEngine)?.reads() ?? ""
        }
        #endif
        DispatchQueue.main.async {
            UIPasteboard.general.string = text
            call.resolve(["length": text.count])
        }
    }

    @objc func copyLog(_ call: CAPPluginCall) {
        let text = CaptureLog.shared.read()
        DispatchQueue.main.async {
            UIPasteboard.general.string = text
            call.resolve(["length": text.count])
        }
    }

    @objc func clearLog(_ call: CAPPluginCall) {
        CaptureLog.shared.clear()
        call.resolve()
    }
}

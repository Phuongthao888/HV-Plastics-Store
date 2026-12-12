import Foundation
import Network

/// Gửi lệnh ESC/POS thẳng tới máy in nhiệt qua TCP (thường cổng 9100) trong mạng WiFi/LAN của cửa hàng.
final class RawPrinter {
    private let queue = DispatchQueue(label: "vn.hvplastics.printer")

    /// data rỗng = chỉ thử kết nối. completion(nil) khi thành công, completion(lỗi) khi thất bại.
    func send(host: String, port: Int, data: Data, completion: @escaping (String?) -> Void) {
        let host = host.trimmingCharacters(in: .whitespaces)
        guard !host.isEmpty else { return completion("Chưa nhập địa chỉ IP máy in.") }
        guard (1...65535).contains(port), let nwPort = NWEndpoint.Port(rawValue: UInt16(port)) else {
            return completion("Cổng máy in không hợp lệ.")
        }

        let conn = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: .tcp)
        var done = false
        var lastError: NWError?

        func finish(_ message: String?) {
            if done { return }
            done = true
            conn.stateUpdateHandler = nil
            conn.cancel()
            completion(message)
        }

        // Lần đầu iPhone hiện hộp thoại xin quyền Mạng cục bộ: kết nối ở trạng thái "waiting" tới khi người dùng chọn.
        queue.asyncAfter(deadline: .now() + 12) {
            finish(RawPrinter.describe(lastError, host: host, port: port, timedOut: true))
        }

        conn.stateUpdateHandler = { state in
            switch state {
            case .ready:
                if data.isEmpty { return finish(nil) }
                conn.send(content: data, completion: .contentProcessed { error in
                    if let error = error {
                        return finish("Lỗi gửi tới máy in: \(error.localizedDescription)")
                    }
                    // Chờ chút cho máy in nhận hết rồi mới đóng kết nối.
                    self.queue.asyncAfter(deadline: .now() + 0.4) { finish(nil) }
                })
            case .waiting(let error):
                lastError = error
            case .failed(let error):
                finish(RawPrinter.describe(error, host: host, port: port, timedOut: false))
            default:
                break
            }
        }
        conn.start(queue: queue)
    }

    static func describe(_ error: NWError?, host: String, port: Int, timedOut: Bool) -> String {
        if case .dns(let code)? = error, code == -65570 {
            return "iPhone chưa cho app dùng Mạng cục bộ. Vào Cài đặt iPhone › HV Plastics, bật \"Mạng cục bộ\" rồi in lại."
        }
        if case .posix(let code)? = error {
            switch code {
            case .ECONNREFUSED:
                return "Máy in \(host):\(port) từ chối kết nối (sai IP hoặc cổng?)."
            case .EHOSTUNREACH, .ENETUNREACH, .EHOSTDOWN, .ETIMEDOUT:
                return "Không thấy máy in \(host) trong mạng. Máy in đã bật chưa? iPhone có đang bắt WiFi của cửa hàng không?"
            default:
                break
            }
        }
        if timedOut {
            return "Hết thời gian chờ máy in \(host):\(port). Kiểm tra máy in đã bật, iPhone bắt cùng WiFi với máy in và app được phép dùng Mạng cục bộ."
        }
        return "Không kết nối được máy in \(host):\(port): \(error?.localizedDescription ?? "lỗi không rõ")."
    }
}

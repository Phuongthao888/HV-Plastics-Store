package vn.hvplastics.store;

import java.io.IOException;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.InetSocketAddress;
import java.net.NoRouteToHostException;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;

/** Gửi lệnh ESC/POS thẳng tới máy in nhiệt qua TCP (thường cổng 9100) trong mạng WiFi / LAN của cửa hàng. */
final class RawPrinter {
    private static final int CONNECT_TIMEOUT_MS = 8000;

    /** data rỗng = chỉ thử kết nối. Trả về null khi thành công, câu báo lỗi khi thất bại. Chạy trên luồng nền. */
    static String send(String host, int port, byte[] data) {
        host = host == null ? "" : host.trim();
        if (host.isEmpty()) return "Chưa nhập địa chỉ IP máy in.";
        if (port < 1 || port > 65535) return "Cổng máy in không hợp lệ.";
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), CONNECT_TIMEOUT_MS);
            socket.setSoTimeout(CONNECT_TIMEOUT_MS);
            if (data != null && data.length > 0) {
                OutputStream out = socket.getOutputStream();
                out.write(data);
                out.flush();
                // Chờ chút cho máy in nhận hết rồi mới đóng kết nối.
                Thread.sleep(400);
            }
            return null;
        } catch (ConnectException e) {
            return "Máy in " + host + ":" + port + " từ chối kết nối (sai IP hoặc cổng?).";
        } catch (NoRouteToHostException | UnknownHostException e) {
            return "Không thấy máy in " + host + " trong mạng. Máy in đã bật chưa? Điện thoại có đang bắt WiFi của cửa hàng không?";
        } catch (SocketTimeoutException e) {
            return "Hết thời gian chờ máy in " + host + ":" + port + ". Kiểm tra máy in đã bật và điện thoại bắt cùng WiFi với máy in.";
        } catch (IOException e) {
            return "Không kết nối được máy in " + host + ":" + port + ": " + e.getMessage();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "Lệnh in bị gián đoạn.";
        }
    }

    private RawPrinter() {}
}

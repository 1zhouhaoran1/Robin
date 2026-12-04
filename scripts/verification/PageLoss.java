import java.io.IOException;
import java.net.*;
import java.nio.file.*;
import java.util.List;
import org.springframework.boot.loader.launch.JarLauncher;

// Diagnostic launcher for a separate, isolated run of the stock service archive.
// Only counts requests. No request bodies, identifiers, credentials, or responses are retained.
public final class PageLoss extends ProxySelector {
    private final ProxySelector previous = ProxySelector.getDefault();
    private final Path control;
    private final String platform;
    private final Socket reserved = new Socket();
    private int count;

    private PageLoss(Path control, String platform) throws IOException {
        this.control = control;
        this.platform = platform;
        reserved.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0));
    }
    private boolean matches(URI uri) {
        if (!"https".equals(uri.getScheme())) return false;
        return switch (platform) {
            case "qq-music" -> "u.y.qq.com".equals(uri.getHost()) && "/cgi-bin/musicu.fcg".equals(uri.getPath());
            case "netease" -> ("interfacepc.music.163.com".equals(uri.getHost()) || "music.163.com".equals(uri.getHost()))
                              && uri.getPath().endsWith("/v3/song/detail");
            case "kugou" -> "gateway.kugou.com".equals(uri.getHost()) && "/v4/get_list_all_file_v3".equals(uri.getPath());
            default -> false;
        };
    }
    @Override public synchronized List<Proxy> select(URI uri) {
        if (matches(uri)) {
            try {
                if (Files.deleteIfExists(control.resolve("reset"))) count = 0;
                count++;
                Files.writeString(control.resolve("requests"), Integer.toString(count));
                Path target = control.resolve("fail-at");
                if (Files.exists(target) && count == Integer.parseInt(Files.readString(target).trim())) {
                    Files.delete(target);
                    Files.writeString(control.resolve("refused"), Integer.toString(count));
                    // A port held by an unconnected client socket cannot accept a connection.
                    return List.of(new Proxy(Proxy.Type.HTTP, reserved.getLocalSocketAddress()));
                }
            } catch (IOException e) { throw new IllegalStateException("Diagnostic control unavailable", e); }
        }
        return previous == null ? List.of(Proxy.NO_PROXY) : previous.select(uri);
    }
    @Override public void connectFailed(URI uri, SocketAddress sa, IOException ex) {
        if (previous != null && !reserved.getLocalSocketAddress().equals(sa)) previous.connectFailed(uri, sa, ex);
    }
    public static void main(String[] args) throws Exception {
        Path control = Path.of(System.getenv("ROBIN_QA_PAGE_CONTROL"));
        ProxySelector.setDefault(new PageLoss(control, System.getenv("ROBIN_QA_PLATFORM")));
        JarLauncher.main(args);
    }
}

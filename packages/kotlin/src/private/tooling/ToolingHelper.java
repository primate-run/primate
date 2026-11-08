import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.gradle.tooling.BuildCancelledException;
import org.gradle.tooling.BuildException;
import org.gradle.tooling.CancellationTokenSource;
import org.gradle.tooling.GradleConnectionException;
import org.gradle.tooling.GradleConnector;
import org.gradle.tooling.ProjectConnection;
import org.gradle.tooling.model.build.BuildEnvironment;

public final class ToolingHelper {
  private static final String PROTOCOL = "1";
  private static final Base64.Decoder DECODER = Base64.getDecoder();
  private static final Base64.Encoder ENCODER = Base64.getEncoder();

  private static void send(String... fields) {
    synchronized (System.out) {
      System.out.println(String.join("\t", fields));
      System.out.flush();
    }
  }

  private static String decode(String value) {
    return new String(DECODER.decode(value), StandardCharsets.UTF_8);
  }

  private static String encode(String value) {
    return ENCODER.encodeToString(value.getBytes(StandardCharsets.UTF_8));
  }

  private static void build(
      ProjectConnection connection,
      ExecutorService executor,
      AtomicReference<CancellationTokenSource> active,
      String id,
      String task) {
    var cancellation = GradleConnector.newCancellationTokenSource();
    if (!active.compareAndSet(null, cancellation)) {
      send("RESULT", id, "2", encode("another Kotlin build is active"));
      return;
    }
    executor.submit(() -> {
      var output = new ByteArrayOutputStream();
      int code = 0;
      try {
        connection.newBuild()
          .forTasks(task)
          .withArguments("--console=plain", "--warning-mode=all")
          .withCancellationToken(cancellation.token())
          .setStandardOutput(output)
          .setStandardError(output)
          .run();
      } catch (BuildCancelledException error) {
        code = 3;
      } catch (BuildException error) {
        code = 1;
        output.writeBytes(("\n" + error.getMessage()).getBytes(StandardCharsets.UTF_8));
      } catch (GradleConnectionException error) {
        code = 2;
        output.writeBytes(("\n" + error).getBytes(StandardCharsets.UTF_8));
      } catch (Throwable error) {
        code = 2;
        output.writeBytes(("\n" + error).getBytes(StandardCharsets.UTF_8));
      } finally {
        active.compareAndSet(cancellation, null);
        send("RESULT", id, Integer.toString(code),
          ENCODER.encodeToString(output.toByteArray()));
      }
    });
  }

  private static void shutdown(
      ProjectConnection connection,
      ExecutorService executor,
      AtomicReference<CancellationTokenSource> active,
      AtomicBoolean closing) {
    if (!closing.compareAndSet(false, true)) return;
    var forced = new Thread(() -> {
      try {
        Thread.sleep(5_000);
      } catch (InterruptedException ignored) {
        return;
      }
      Runtime.getRuntime().halt(2);
    });
    forced.setDaemon(true);
    forced.start();
    var cancellation = active.get();
    if (cancellation != null) cancellation.cancel();
    executor.shutdownNow();
    try {
      connection.close();
      executor.awaitTermination(4, TimeUnit.SECONDS);
    } catch (InterruptedException ignored) {
      Thread.currentThread().interrupt();
    }
  }

  public static void main(String[] args) throws Exception {
    if (args.length < 2 || args.length > 3) {
      throw new IllegalArgumentException("expected project and Gradle home paths");
    }
    var connection = GradleConnector.newConnector()
      .forProjectDirectory(new File(args[0]))
      .useInstallation(new File(args[1]))
      .connect();
    var executor = Executors.newSingleThreadExecutor();
    var active = new AtomicReference<CancellationTokenSource>();
    var closing = new AtomicBoolean();
    if (args.length == 3 && args[2].equals("watch-parent")) {
      ProcessHandle.current().parent().ifPresent(parent ->
        parent.onExit().thenRun(() -> {
          shutdown(connection, executor, active, closing);
          System.exit(0);
        }));
    }
    try (var input = System.in) {
      var version = connection.getModel(BuildEnvironment.class)
        .getGradle().getGradleVersion();
      send("READY", PROTOCOL, version);
      var reader = new java.io.BufferedReader(
        new java.io.InputStreamReader(input, StandardCharsets.UTF_8));
      String line;
      while ((line = reader.readLine()) != null) {
        var fields = line.split("\t", -1);
        if (fields[0].equals("BUILD") && fields.length == 3) {
          build(connection, executor, active, fields[1], decode(fields[2]));
        } else if (fields[0].equals("CLOSE") && fields.length == 1) {
          break;
        } else {
          send("PROTOCOL_ERROR", encode(line));
        }
      }
    } finally {
      shutdown(connection, executor, active, closing);
    }
  }
}

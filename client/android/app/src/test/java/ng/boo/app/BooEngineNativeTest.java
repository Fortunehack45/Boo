package ng.boo.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;

import com.getcapacitor.annotation.CapacitorPlugin;
import org.junit.Test;

public class BooEngineNativeTest {
  @Test
  public void nativeLibraryAbsentDegradesGracefullyOnJvmHost() {
    // Host JVM unit tests do not load Android ARM64/ARMv7 .so libraries; ensure BooEngineNative handles this without crashing.
    assertFalse(BooEngineNative.isLoaded());
    assertNotNull(BooEngineNative.getLoadError());
  }

  @Test
  public void pluginRegistersUnderExpectedCapacitorName() {
    CapacitorPlugin annotation = BooEnginePlugin.class.getAnnotation(CapacitorPlugin.class);
    assertNotNull(annotation);
    assertEquals("BooEngine", annotation.name());
  }
}

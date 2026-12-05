package com.pvzge.gardendless;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

public class GameResourcesTest {
    private static byte[] archive(Map<String, String> files) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(output)) {
            for (Map.Entry<String, String> file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return output.toByteArray();
    }

    private static String index(String version) {
        return "<title>PvZ2 Gardendless | " + version + "</title>";
    }

    private static void require(boolean condition) {
        if (!condition) throw new AssertionError("Game resource check failed");
    }

    public static void main(String[] args) throws Exception {
        Path files = Files.createTempDirectory("test-game-resources");
        try {
            Path current = Files.createDirectory(files.resolve("pvzge_web"));
            Path backup = files.resolve("pvzge_web_backup");
            Files.writeString(current.resolve("index.html"), index("0.16.24"));
            Path save = Files.writeString(files.resolve("webview-save"), "keep save");
            require(GameResources.newer("0.16.31", GameResources.version(current.toFile())));
            require(!GameResources.newer("0.16.31", "0.16.31"));
            require(!GameResources.newer("0.16.31", "0.17.0"));
            require(!GameResources.newer("0.16.31", null));

            // Interrupt between renames, then restore the old directory.
            Files.move(current, backup);
            GameResources.recover(files.toFile());
            require("0.16.24".equals(GameResources.version(current.toFile())));

            for (Map<String, String> invalid : java.util.List.of(
                    Map.of("index.html", index("0.16.31")),
                    Map.of("../webview-save", "bad"))) {
                try {
                    GameResources.install(files.toFile(), new ByteArrayInputStream(archive(invalid)), "0.16.31");
                    throw new AssertionError("Invalid archive was installed");
                } catch (IOException expected) {
                    require("0.16.24".equals(GameResources.version(current.toFile())));
                    require("keep save".equals(Files.readString(save)));
                }
            }

            byte[] bundle = archive(Map.of("index.html", index("0.16.31"),
                "src/settings.json", "{}", "assets/main/index.js", "game module"));
            GameResources.install(files.toFile(), new ByteArrayInputStream(bundle), "0.16.31");
            require("0.16.31".equals(GameResources.version(current.toFile())));
            require(!Files.exists(backup) && !Files.exists(files.resolve("pvzge_web_new")));
            require("keep save".equals(Files.readString(save)));
        } finally {
            try (var paths = Files.walk(files)) {
                for (Path path : (Iterable<Path>) paths.sorted(Comparator.reverseOrder())::iterator) Files.delete(path);
            }
        }
    }
}

package com.pvzge.gardendless;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Comparator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class GameResources {
    private static final Pattern VERSION = Pattern.compile("[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}");
    private static final Pattern TITLE_VERSION = Pattern.compile(
        "<title>[^<]*?(" + VERSION.pattern() + ")[^<]*</title>", Pattern.CASE_INSENSITIVE);

    private GameResources() {}

    static String version(File directory) throws IOException {
        File index = new File(directory, "index.html");
        if (!index.isFile()) return null;
        Matcher match = TITLE_VERSION.matcher(new String(Files.readAllBytes(index.toPath()), StandardCharsets.UTF_8));
        return match.find() ? match.group(1) : null;
    }

    static boolean newer(String candidate, String installed) {
        if (candidate == null || installed == null || !VERSION.matcher(candidate).matches()
                || !VERSION.matcher(installed).matches()) return false;
        String[] left = candidate.split("\\.");
        String[] right = installed.split("\\.");
        for (int part = 0; part < left.length; part++) {
            int comparison = Integer.compare(Integer.parseInt(left[part]), Integer.parseInt(right[part]));
            if (comparison != 0) return comparison > 0;
        }
        return false;
    }

    static synchronized void recover(File files) throws IOException {
        File current = new File(files, "pvzge_web");
        File previous = new File(files, "pvzge_web_backup");
        if (!current.exists() && previous.isDirectory()) {
            Files.move(previous.toPath(), current.toPath(), StandardCopyOption.ATOMIC_MOVE);
        }
    }

    static synchronized void install(File files, InputStream archive, String candidate) throws IOException {
        Path current = files.toPath().resolve("pvzge_web");
        Path staging = files.toPath().resolve("pvzge_web_new");
        Path previous = files.toPath().resolve("pvzge_web_backup");
        recover(files);
        remove(staging);
        Files.createDirectories(staging);
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(archive))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                Path path = staging.resolve(entry.getName()).normalize();
                if (!path.startsWith(staging) || path.equals(staging)) {
                    throw new IOException("Game archive entry outside resource directory");
                }
                if (entry.isDirectory()) {
                    Files.createDirectories(path);
                } else {
                    Files.createDirectories(path.getParent());
                    Files.copy(zip, path);
                }
                zip.closeEntry();
            }
            String version = version(staging.toFile());
            if (version == null || (!candidate.isEmpty() && !candidate.equals(version))
                    || !Files.isRegularFile(staging.resolve("src/settings.json"))
                    || !Files.isRegularFile(staging.resolve("assets/main/index.js"))) {
                throw new IOException("Incomplete or mismatched game archive");
            }
            remove(previous);
            if (Files.exists(current)) Files.move(current, previous, StandardCopyOption.ATOMIC_MOVE);
            Files.move(staging, current, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException | RuntimeException failure) {
            try {
                recover(files);
                remove(staging);
            } catch (IOException rollbackFailure) {
                failure.addSuppressed(rollbackFailure);
            }
            throw failure;
        }
        // The old directory has served its rollback purpose once the validated bundle is active.
        try {
            remove(previous);
        } catch (IOException ignored) {
            // A later installation can remove the old directory. The new bundle is already active.
        }
    }

    private static void remove(Path directory) throws IOException {
        if (!Files.exists(directory)) return;
        try (Stream<Path> paths = Files.walk(directory)) {
            for (Path path : (Iterable<Path>) paths.sorted(Comparator.reverseOrder())::iterator) {
                Files.delete(path);
            }
        }
    }
}

package com.bladebook.consumers.handler;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestStreamHandler;
import com.bladebook.core.events.TtlArchive;
import com.bladebook.core.logging.JsonLogs;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.logging.Logger;

/** {@code consumer-ttl-archiver}: each TTL removal on the table's stream, to the archive bucket (ADR-MASTER section 20). */
public final class TtlArchiver implements RequestStreamHandler {

    private static final Logger LOG = Logger.getLogger(TtlArchiver.class.getName());
    private static volatile TtlArchive archive;

    static {
        JsonLogs.install(); // every line this function writes is JSON (Batch 32b)
    }

    @Override
    public void handleRequest(InputStream in, OutputStream out, Context context) throws IOException {
        TtlArchive ttlArchive = archive;
        if (ttlArchive == null) {
            synchronized (TtlArchiver.class) {
                if (archive == null) {
                    archive = TtlArchive.fromEnvironment();
                }
                ttlArchive = archive;
            }
        }
        TtlArchive.Archived archived = ttlArchive.run(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        LOG.info("consumer-ttl-archiver: " + archived.archived() + " archived, " + archived.ignored() + " not TTL removals");
    }
}

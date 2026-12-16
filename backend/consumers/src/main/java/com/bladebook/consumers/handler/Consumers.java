package com.bladebook.consumers.handler;

import com.amazonaws.services.lambda.runtime.Context;
import com.bladebook.core.events.EventConsumers;
import com.bladebook.core.logging.JsonLogs;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** What every consumer's handler does: reads the event and hands it to core. Set up once per container. */
final class Consumers {

    private static volatile EventConsumers consumers;

    static {
        JsonLogs.install(); // every line this function writes is JSON (Batch 32b)
    }

    private Consumers() {
    }

    static void run(EventConsumers.Event event, InputStream in, Context context) throws IOException {
        // core logs the run's counts as JSON, with its correlation ID (Batch 32b).
        get().run(event, new String(in.readAllBytes(), StandardCharsets.UTF_8), context.getAwsRequestId());
    }

    private static EventConsumers get() {
        EventConsumers c = consumers;
        if (c == null) {
            synchronized (Consumers.class) {
                if (consumers == null) {
                    consumers = EventConsumers.fromEnvironment();
                }
                c = consumers;
            }
        }
        return c;
    }
}

package com.bladebook.consumers.handler;

import com.amazonaws.services.lambda.runtime.Context;
import com.bladebook.core.events.ScheduledRuns;
import com.bladebook.core.logging.JsonLogs;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** What every scheduled job's handler does: reads the Scheduler's input and hands it to core. Set up once per container. */
final class Jobs {

    private static volatile ScheduledRuns runs;

    static {
        JsonLogs.install(); // every line this function writes is JSON (Batch 32b)
    }

    private Jobs() {
    }

    static void run(ScheduledRuns.Job expected, InputStream in, Context context) throws IOException {
        ScheduledRuns.Outcome o = get().run(new String(in.readAllBytes(), StandardCharsets.UTF_8), context.getAwsRequestId());
        if (o.job() != expected && !(expected == ScheduledRuns.Job.LESSON_ROLLER && o.job() == ScheduledRuns.Job.YEAR_CLOSE)) {
            throw new IllegalStateException(o.job().rule + " was sent to " + expected.rule + "'s function");
        }
        // core logs the counts as JSON; the completion metric stays its own line, which CloudWatch reads (EMF).
        if (o.metric() != null) {
            context.getLogger().log(o.metric());
        }
    }

    private static ScheduledRuns get() {
        ScheduledRuns r = runs;
        if (r == null) {
            synchronized (Jobs.class) {
                if (runs == null) {
                    runs = ScheduledRuns.fromEnvironment();
                }
                r = runs;
            }
        }
        return r;
    }
}

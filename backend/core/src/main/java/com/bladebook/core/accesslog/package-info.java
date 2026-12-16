/**
 * Who read whose personal data (ADR-012): {@link com.bladebook.core.accesslog.AccessLog} gathers a request's lines and
 * {@link com.bladebook.core.accesslog.CloudWatchAccessLog} writes them to the access-log group. Also the request's
 * correlation ID ({@link com.bladebook.core.accesslog.RequestIds}, ADR-010 d8).
 */
package com.bladebook.core.accesslog;

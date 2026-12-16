/**
 * Local mode only: the stand-in for the table's stream (SC-20) and the local copies of the family and
 * {@code support-ticket-writer} roles' IAM limits, so a call AWS would refuse fails locally too.
 * {@link com.bladebook.core.data.TenantClients#local} refuses to start unless the endpoint is localhost.
 */
package com.bladebook.core.data.local;

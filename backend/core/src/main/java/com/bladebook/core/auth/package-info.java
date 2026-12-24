/**
 * Sign-in checks both APIs share, framework-free: whether a request's session is still signed in at Cognito.
 * The APIs verify the tokens' signatures with Spring; this package decides what the verified claims
 * and Cognito's answer mean.
 */
package com.bladebook.core.auth;

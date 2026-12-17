package com.bladebook.api.client.security;

import com.bladebook.core.auth.SessionCheck;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * After {@link FamilyTokenFilter}: a signed-out session stops working at once (ADR-023, amended 2026-11-25; G-34). The
 * access token in {@link SessionCheck#HEADER} is verified against the same user pool's keys, then {@link SessionCheck}
 * asks Cognito. Missing, mismatched or revoked is 401, which the website treats as signed out; Cognito unreachable is
 * 503, never a pass.
 */
public final class LiveSessionFilter extends OncePerRequestFilter {

    private final JwtDecoder decoder;
    private final SessionCheck check;

    public LiveSessionFilter(JwtDecoder decoder, SessionCheck check) {
        this.decoder = decoder;
        this.check = check;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth instanceof JwtAuthenticationToken) {
            SessionCheck.Outcome outcome = outcome(request.getHeader(SessionCheck.HEADER),
                    ((JwtAuthenticationToken) auth).getToken().getSubject());
            if (outcome == SessionCheck.Outcome.SIGNED_OUT) {
                FamilyTokenFilter.write(response, 401, "SIGNED_OUT", "Please log in.");
                return;
            }
            if (outcome == SessionCheck.Outcome.UNAVAILABLE) {
                FamilyTokenFilter.write(response, 503, "UNAVAILABLE",
                        "BladeBook can't check your log-in right now. Try again in a minute.");
                return;
            }
        }
        chain.doFilter(request, response);
    }

    private SessionCheck.Outcome outcome(String accessToken, String idTokenSub) {
        if (accessToken == null || accessToken.isBlank()) {
            return SessionCheck.Outcome.SIGNED_OUT;
        }
        Jwt access;
        try {
            access = decoder.decode(accessToken);
        } catch (BadJwtException error) {
            return SessionCheck.Outcome.SIGNED_OUT;
        } catch (JwtException error) {
            return SessionCheck.Outcome.UNAVAILABLE; // the pool's keys couldn't be fetched
        }
        return check.check(access.getClaims(), idTokenSub, accessToken);
    }
}

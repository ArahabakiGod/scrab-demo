package com.scrab.game;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;

@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {

    private boolean sdkReady = false;

    @PluginMethod
    public void signIn(final PluginCall call) {
        final String serverClientId = call.getString("serverClientId");
        if (serverClientId == null || serverClientId.isEmpty()) {
            call.reject("serverClientId is required", "failed");
            return;
        }
        final String appId = getContext().getString(R.string.scrab_pgs_app_id);
        if (appId == null || appId.trim().isEmpty()) {
            call.reject("Play Games project id is not set in this build", "not_configured");
            return;
        }
        try {
            if (!sdkReady) {
                PlayGamesSdk.initialize(getContext());
                sdkReady = true;
            }
            final GamesSignInClient client = PlayGames.getGamesSignInClient(getActivity());
            client.isAuthenticated().addOnCompleteListener(check -> {
                if (check.isSuccessful() && check.getResult().isAuthenticated()) {
                    requestCode(client, serverClientId, call);
                    return;
                }
                client.signIn().addOnCompleteListener(signIn -> {
                    if (!signIn.isSuccessful()) {
                        call.reject("Play Games sign-in failed", "failed");
                    } else if (!signIn.getResult().isAuthenticated()) {
                        call.reject("Play Games sign-in cancelled", "cancelled");
                    } else {
                        requestCode(client, serverClientId, call);
                    }
                });
            });
        } catch (RuntimeException e) {
            call.reject("Play Games is not available", "failed");
        }
    }

    private void requestCode(GamesSignInClient client, String serverClientId, PluginCall call) {
        client.requestServerSideAccess(serverClientId, false).addOnCompleteListener(task -> {
            String code = task.isSuccessful() ? task.getResult() : null;
            if (code == null || code.isEmpty()) {
                call.reject("Play Games gave no server auth code", "failed");
                return;
            }
            JSObject result = new JSObject();
            result.put("code", code);
            call.resolve(result);
        });
    }
}

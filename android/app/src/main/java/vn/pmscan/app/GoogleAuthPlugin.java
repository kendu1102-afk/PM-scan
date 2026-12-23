package vn.pmscan.app;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

/**
 * Xin quyền Google Drive (drive.file) qua Google Play Services.
 * Google nhận diện ứng dụng bằng tên gói + dấu SHA-1 của khóa ký, nên không cần Client ID trong mã nguồn.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final Scope DRIVE_FILE = new Scope("https://www.googleapis.com/auth/drive.file");
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        launcher = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = pending;
            pending = null;
            if (call == null) return;
            Intent data = result.getData();
            if (result.getResultCode() != Activity.RESULT_OK && data == null) {
                call.reject("Đã hủy đăng nhập Google");
                return;
            }
            try {
                finish(call, client().getAuthorizationResultFromIntent(data));
            } catch (ApiException e) {
                call.reject(explain(e), e);
            }
        });
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(getActivity());
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        String expired = call.getString("expired");
        if (expired == null) {
            request(call);
            return;
        }
        // Token bị Drive từ chối vẫn còn trong bộ nhớ đệm của Play Services, phải xóa mới xin được token mới
        client()
            .clearToken(ClearTokenRequest.builder().setToken(expired).build())
            .addOnCompleteListener(t -> request(call));
    }

    private void request(PluginCall call) {
        AuthorizationRequest req = AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(DRIVE_FILE)).build();
        client()
            .authorize(req)
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    finish(call, result);
                } else if (!Boolean.TRUE.equals(call.getBoolean("interactive", false)) || result.getPendingIntent() == null) {
                    call.reject("Cần đăng nhập lại Google");
                } else if (pending != null) {
                    call.reject("Cửa sổ đăng nhập đang mở");
                } else {
                    pending = call;
                    launcher.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                }
            })
            .addOnFailureListener(e -> call.reject(explain(e), e));
    }

    private void finish(PluginCall call, AuthorizationResult result) {
        if (result.getAccessToken() == null || !result.getGrantedScopes().contains(DRIVE_FILE.getScopeUri())) {
            call.reject("Bạn chưa cho phép lưu tệp vào Google Drive");
            return;
        }
        call.resolve(new JSObject().put("token", result.getAccessToken()));
    }

    private static String explain(Exception e) {
        int code = e instanceof ApiException ? ((ApiException) e).getStatusCode() : 0;
        if (code == 10) return "Google chưa nhận ra ứng dụng: kiểm tra tên gói và SHA-1 trong Google Cloud";
        if (code == 7) return "Không có mạng để đăng nhập Google";
        if (code == 16) return "Đã hủy đăng nhập Google";
        return "Đăng nhập Google không thành công (mã " + code + ")";
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        Identity.getSignInClient(getActivity()).signOut().addOnCompleteListener(t -> call.resolve());
    }
}

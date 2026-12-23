package org.converune.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.EditText;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private WebView view;
    private Uri home;
    private PermissionRequest pending;
    private ValueCallback<Uri[]> picker;
    private final String defaultUrl = "https://converune.wilbot.link/app";

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && uri.getUserInfo() == null
            && home.getHost().equalsIgnoreCase(uri.getHost())
            && (home.getPort() < 0 ? 443 : home.getPort()) == (uri.getPort() < 0 ? 443 : uri.getPort());
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        String base = getPreferences(MODE_PRIVATE).getString("home", null);
        if (base == null) choose(); else open(Uri.parse(base));
    }

    private void choose() {
        EditText input = new EditText(this);
        input.setText(defaultUrl);
        input.setSingleLine();
        new AlertDialog.Builder(this).setTitle("Converune server")
            .setMessage("Choose a trusted HTTPS app URL. This server supplies the chat interface. Clear app data to change servers.")
            .setView(input).setCancelable(false).setNegativeButton("Exit",(d,w) -> finish())
            .setPositiveButton("Connect",(d,w) -> {
                Uri url = Uri.parse(input.getText().toString().trim());
                if (!"https".equals(url.getScheme()) || url.getHost()==null || url.getUserInfo()!=null
                    || url.getQuery()!=null || url.getFragment()!=null || !url.toString().endsWith("/app")
                    || url.toString().contains("\\")) { choose(); return; }
                getPreferences(MODE_PRIVATE).edit().putString("home",url.toString()).apply();
                open(url);
            }).show();
    }

    private void open(Uri url) {
        home = url;
        view = new WebView(this);
        view.setFitsSystemWindows(true);
        setContentView(view);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view,false);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri dest = req.getUrl();
                if (trusted(dest)) return false;
                if (req.isForMainFrame() && req.hasGesture() && "https".equals(dest.getScheme())) {
                    Intent link = new Intent(Intent.ACTION_VIEW,dest);
                    if (link.resolveActivity(getPackageManager()) != null) startActivity(link);
                }
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) {
                if (pending != null || !trusted(req.getOrigin())) { req.deny(); return; }
                ArrayList<String> wanted = new ArrayList<>();
                for (String resource: req.getResources()) {
                    if (resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) wanted.add(Manifest.permission.RECORD_AUDIO);
                    else if (resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) wanted.add(Manifest.permission.CAMERA);
                    else {req.deny();return;}
                }
                if (wanted.isEmpty()) { req.deny(); return; }
                pending = req;
                requestPermissions(wanted.toArray(new String[0]),10);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest req) {
                if (req==pending) pending=null;
            }
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params) {
                if (picker!=null || v.getUrl()==null || !trusted(Uri.parse(v.getUrl()))) return false;
                String[] allowed = {"image/*","audio/*","video/*"};
                for (String type: params.getAcceptTypes()) {
                    if (type.contains("json") || type.contains("cvhistory") || type.equals("application/octet-stream")) {
                        allowed = new String[]{"application/json","text/plain","application/octet-stream"};
                        break;
                    }
                }
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES,allowed)
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                picker=cb;
                try { startActivityForResult(pick,11); } catch (android.content.ActivityNotFoundException e) {picker=null;return false;}
                return true;
            }
        });
        view.loadUrl(home.toString());
    }
    @Override public void onRequestPermissionsResult(int code,String[] perms,int[] results) {
        if (code!=10 || pending==null) return;
        PermissionRequest req = pending;
        pending=null;
        boolean ok = results.length==req.getResources().length && trusted(req.getOrigin());
        for (int result: results) ok &= result==PackageManager.PERMISSION_GRANTED;
        if (ok) req.grant(req.getResources()); else req.deny();
    }
    @Override protected void onActivityResult(int code,int result,Intent data) {
        if (code!=11 || picker==null) return;
        ArrayList<Uri> files = new ArrayList<>();
        if (result==RESULT_OK && data!=null) {
            if (data.getClipData()!=null) {
                for(int i=0;i<Math.min(4,data.getClipData().getItemCount());i++) files.add(data.getClipData().getItemAt(i).getUri());
            } else files.add(data.getData());
        }
        files.removeIf(uri -> uri==null || !"content".equals(uri.getScheme()));
        picker.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
        picker=null;
    }
    @Override public void onBackPressed() {
        if (view!=null && view.canGoBack()) view.goBack(); else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        if (picker!=null) picker.onReceiveValue(null);
        if (pending!=null) pending.deny();
        if (view!=null) view.destroy();
        super.onDestroy();
    }
}

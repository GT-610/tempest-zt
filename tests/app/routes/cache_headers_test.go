package routes

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/GT-610/tempest-zt/web"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// embeddedBundle returns the built console bundle, skipping a checkout that
// embeds only the placeholder. The backend CI job tests in that state.
func embeddedBundle(t *testing.T) fs.FS {
	t.Helper()

	assets, err := web.Assets()
	require.NoError(t, err)

	_, err = fs.Stat(assets, "index.html")
	if os.IsNotExist(err) && os.Getenv("REQUIRE_EMBEDDED_CONSOLE") != "1" {
		t.Skip("frontend bundle is not built into this checkout")
	}
	require.NoError(t, err, "expected the built console in the Go binary")

	return assets
}

// An API response can carry a session's data, and the endpoints that create a
// user or reset a password answer with a one-time password, so nothing on this
// surface may be stored by a browser or an intermediary.
func TestAPIResponsesAreNotCacheable(t *testing.T) {
	app, _ := newTestApp(t, initialized(true))

	for _, path := range []string{"/api/health", "/api/ready", "/api/system/status", "/api/networks"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()

			assert.Equal(t, "no-store", resp.Header.Get("Cache-Control"))
		})
	}
}

// The shell is served from three entry points: the static index at the root,
// the file itself, and the fallback that answers a client route. They are
// separate code paths, and a stored copy of any one of them outlives the build
// whose filenames it names, so each has to carry both directives.
func TestConsoleShellIsNotCacheableOnEveryEntryPoint(t *testing.T) {
	embeddedBundle(t)
	app, _ := newTestApp(t, initialized(true))

	for _, path := range []string{"/", "/index.html", "/networks/8056c2e21c000001"} {
		t.Run(path, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()

			require.Equal(t, http.StatusOK, resp.StatusCode)
			assert.Equal(t, "no-store", resp.Header.Get("Cache-Control"))
			assert.Equal(t, "no-store", resp.Header.Get("CDN-Cache-Control"))
		})
	}
}

// The console's hashed assets are cached for a year, so the marker must not
// have leaked onto the whole process. The shell is deliberately uncacheable, so
// the asset is what carries this invariant.
func TestConsoleAssetsAreNotMarkedNoStore(t *testing.T) {
	assets := embeddedBundle(t)

	var assetPath string
	walkErr := fs.WalkDir(assets, "assets", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".js") {
			return nil
		}
		assetPath = "/" + path
		return fs.SkipAll
	})
	require.NoError(t, walkErr)
	require.NotEmpty(t, assetPath)

	app, _ := newTestApp(t, initialized(true))

	req := httptest.NewRequest(http.MethodGet, assetPath, nil)
	resp, err := app.Test(req)
	require.NoError(t, err)
	defer resp.Body.Close()

	require.Equal(t, http.StatusOK, resp.StatusCode)
	assert.Contains(t, resp.Header.Get("Cache-Control"), "max-age=")
}

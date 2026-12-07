package routes

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/GT-610/tempest-zt/web"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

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

// The console's hashed assets are cached for a year, so the marker must not
// have leaked onto the whole process. The app shell is deliberately uncacheable,
// because it names the asset files of one build, so the asset is what carries
// this invariant.
func TestConsoleAssetsAreNotMarkedNoStore(t *testing.T) {
	assets, err := web.Assets()
	require.NoError(t, err)

	// A checkout without a frontend build embeds a placeholder bundle, and
	// there is no asset to ask about.
	if _, err := fs.Stat(assets, "assets"); err != nil {
		t.Skip("frontend bundle is not built into this checkout")
	}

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

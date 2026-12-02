package api

import (
	"context"
	"net/http"
	"time"

	"github.com/divezh/netlane-server/internal/update"
)

func (s *Server) clientRelease(w http.ResponseWriter, r *http.Request) {
	s.clientReleaseMu.Lock()
	if time.Since(s.clientCheckedAt) >= 15*time.Minute {
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		s.clientVersion = update.ClientVersionFloor(ctx)
		cancel()
		if r.Context().Err() == nil {
			s.clientCheckedAt = time.Now()
		}
	}
	version := s.clientVersion
	s.clientReleaseMu.Unlock()
	respond(w, http.StatusOK, map[string]string{"version": version})
}

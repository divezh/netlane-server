package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// MainLocation is the main server among the locations; the others are node ids.
const MainLocation = "main"

// SitePage is the page a server shows to visitors without VPN credentials. An empty HTML means
// the standard site.
type SitePage struct {
	HTML      string
	UpdatedAt string
}

// Site is the page chosen for a location; zero when it shows the standard site.
func (s *Store) Site(ctx context.Context, location string) (SitePage, error) {
	var p SitePage
	err := s.db.QueryRowContext(ctx, "SELECT html,updated_at FROM site_pages WHERE location=?", location).Scan(&p.HTML, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return SitePage{}, nil
	}
	return p, err
}

// SetSite stores the page of a location; an empty html returns it to the standard site. An unknown
// node gives sql.ErrNoRows.
func (s *Store) SetSite(ctx context.Context, actor, location, html string, now time.Time) (SitePage, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return SitePage{}, err
	}
	defer tx.Rollback()
	if location != MainLocation {
		var id string
		if err = tx.QueryRowContext(ctx, "SELECT id FROM nodes WHERE id=?", location).Scan(&id); err != nil {
			return SitePage{}, err
		}
	}
	stamp, action := now.UTC().Format(time.RFC3339), "site.updated"
	page := SitePage{HTML: html, UpdatedAt: stamp}
	if html == "" {
		action, page = "site.reset", SitePage{}
		_, err = tx.ExecContext(ctx, "DELETE FROM site_pages WHERE location=?", location)
	} else {
		_, err = tx.ExecContext(ctx, "INSERT INTO site_pages(location,html,updated_at) VALUES(?,?,?) ON CONFLICT(location) DO UPDATE SET html=excluded.html,updated_at=excluded.updated_at", location, html, stamp)
	}
	if err != nil {
		return SitePage{}, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO audit(happened_at,actor,action,target) VALUES(?,?,?,?)", stamp, actor, action, location); err != nil {
		return SitePage{}, err
	}
	return page, tx.Commit()
}

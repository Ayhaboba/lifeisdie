mod sand;

use std::{
    env,
    net::{Ipv4Addr, SocketAddr},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    Json, Router,
    extract::Query,
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
struct Clock {
    unix_ms: u64,
}

#[derive(Deserialize)]
struct Period {
    start: i64,
    end: i64,
}

fn unix_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn no_cache() -> HeaderMap {
    let mut headers = HeaderMap::new();
    headers.insert("cache-control", "no-store".parse().unwrap());
    headers
}

async fn clock() -> impl IntoResponse {
    (no_cache(), Json(Clock { unix_ms: unix_ms() }))
}

async fn sand_frame(Query(period): Query<Period>) -> Result<impl IntoResponse, StatusCode> {
    let duration = period.end.checked_sub(period.start).filter(|&ms| ms > 0)
        .ok_or(StatusCode::BAD_REQUEST)? as u64;
    let now = unix_ms();
    let elapsed = (i128::from(now) - i128::from(period.start)).clamp(0, i128::from(duration)) as u64;
    Ok((no_cache(), Json(sand::frame(elapsed, duration, now))))
}

async fn index() -> Html<&'static str> {
    Html(include_str!("../web/index.html"))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port = env::var("LIFEISDIE_PORT").map_or(Ok(8766), |value| value.parse::<u16>())?;
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let listener = tokio::net::TcpListener::bind(addr).await?;

    let mut app = Router::new()
        .route("/", get(index))
        .route("/api/clock", get(clock))
        .route("/api/sand", get(sand_frame));
    for (path, body) in [
        ("/grid.mjs", include_str!("../web/grid.mjs")),
        ("/calendar.mjs", include_str!("../web/calendar.mjs")),
        ("/camera.mjs", include_str!("../web/camera.mjs")),
        ("/glasses.mjs", include_str!("../web/glasses.mjs")),
        ("/renderer.mjs", include_str!("../web/renderer.mjs")),
    ] {
        app = app.route(path, get(move || async move {
            ([("content-type", "application/javascript; charset=utf-8")], body)
        }));
    }
    app = app.route("/grid.css", get(|| async {
        ([("content-type", "text/css; charset=utf-8")], include_str!("../web/grid.css"))
    }));
    println!("http://{}", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}

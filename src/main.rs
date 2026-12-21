mod sand;

use std::{
    env,
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    Json, Router,
    extract::{Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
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
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers
}

async fn clock() -> impl IntoResponse {
    (no_cache(), Json(Clock { unix_ms: unix_ms() }))
}

async fn sand_frame(State(scenes): State<Arc<Mutex<sand::Scenes>>>, Query(period): Query<Period>) -> Result<impl IntoResponse, StatusCode> {
    let duration = period.end.checked_sub(period.start).filter(|&ms| ms > 0)
        .ok_or(StatusCode::BAD_REQUEST)? as u64;
    let now = unix_ms();
    let age = (i128::from(now) - i128::from(period.start)).max(0) as u64;
    let frame = tokio::task::spawn_blocking(move || {
        let mut scenes = scenes.lock().map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        Ok::<_, StatusCode>(scenes.frame(period.start, period.end, age, duration))
    }).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)??;
    Ok((no_cache(), Json(frame)))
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
        .route("/api/sand", get(sand_frame))
        .with_state(Arc::new(Mutex::new(sand::Scenes::default())));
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

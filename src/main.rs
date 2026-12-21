use std::{
    env,
    net::{Ipv4Addr, SocketAddr},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    Json, Router,
    http::HeaderMap,
    response::{Html, IntoResponse},
    routing::get,
};
use serde::Serialize;

#[derive(Serialize)]
struct Clock {
    unix_ms: u64,
}

async fn clock() -> impl IntoResponse {
    let unix_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock precedes the Unix epoch")
        .as_millis() as u64;

    let mut headers = HeaderMap::new();
    headers.insert("cache-control", "no-store".parse().unwrap());
    (headers, Json(Clock { unix_ms }))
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
        .route("/api/clock", get(clock));
    let scripts = [
        ("/grid.mjs", include_str!("../web/grid.mjs")),
        ("/calendar.mjs", include_str!("../web/calendar.mjs")),
        ("/layout.mjs", include_str!("../web/layout.mjs")),
        ("/camera.mjs", include_str!("../web/camera.mjs")),
        ("/transitions.mjs", include_str!("../web/transitions.mjs")),
        ("/renderer.mjs", include_str!("../web/renderer.mjs")),
    ];
    for (path, body) in scripts {
        app = app.route(path, get(move || async move {
            ([("content-type", "application/javascript; charset=utf-8")], body)
        }));
    }
    app = app.route("/grid.css", get(|| async {
        (
            [("content-type", "text/css; charset=utf-8")],
            include_str!("../web/grid.css"),
        )
    }));

    println!("http://{}", listener.local_addr()?);
    axum::serve(listener, app).await?;
    Ok(())
}

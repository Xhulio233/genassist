import asyncio
import json
import logging
import time
from typing import Any, Awaitable, Callable
from uuid import UUID

from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from app.core.exceptions.exception_handler import stream_error_body
from app.core.turn_stream import TurnStream, current_stream
from app.core.utils.background_tasks import spawn
from app.core.utils.db_connection_utils import create_tenant_request_scope
from app.middlewares.read_after_write_middleware import ReadAfterWriteMiddleware

logger = logging.getLogger(__name__)


def stream_turn(request: Request, run_turn: Callable[[], Awaitable[dict]], conversation_id: UUID) -> StreamingResponse:
    """Stream a chat turn that runs in a tracked task with its own DB scope."""
    return _stream(
        request,
        TurnStream(str(conversation_id)),
        run_turn,
        done_field="conversation",
        task_name=f"chat-turn:{conversation_id}",
        log_finish=lambda outcome, ms: logger.info(
            "Streamed chat turn %s in %.0fms (conversation %s)", outcome, ms, conversation_id
        ),
    )


def stream_test_run(request: Request, run: Callable[[], Awaitable[Any]], *, name: str) -> StreamingResponse:
    """
    Stream a Studio test run: ``node`` frames while it runs, for each node of the graph the run
    watches (it calls turn_stream.report_node_runs), then ``done`` with the result the plain
    route would answer, or ``error`` with its error envelope. Reply text is not streamed.
    """
    stream = TurnStream(name)
    stream.withhold_text()

    async def encoded() -> Any:
        result = jsonable_encoder(await run())
        # Refuse NaN/Infinity as the plain JSON answer does: the browser could not parse them.
        json.dumps(result, allow_nan=False)
        return result

    return _stream(
        request,
        stream,
        encoded,
        done_field="result",
        task_name=name,
        log_finish=lambda outcome, ms: logger.info("Streamed %s %s in %.0fms", name, outcome, ms),
    )


def _stream(
    request: Request,
    stream: TurnStream,
    work: Callable[[], Awaitable[Any]],
    *,
    done_field: str,
    task_name: str,
    log_finish: Callable[[str, float], None],
) -> StreamingResponse:
    async def run() -> None:
        current_stream.set(stream)
        started = time.perf_counter()
        outcome = "cancelled"
        try:
            async with create_tenant_request_scope():
                payload = await work()
            await ReadAfterWriteMiddleware.remember_write(request)
            outcome = "done"
            stream.emit("done", **{done_field: payload})
        except Exception as e:
            body = stream_error_body(request, e)
            outcome = f"{body['error_code']} {body.get('error_key') or ''}".rstrip()
            stream.emit("error", **body)
        finally:
            stream.close()
            log_finish(outcome, (time.perf_counter() - started) * 1000)

    task = spawn(run(), name=task_name)
    return StreamingResponse(
        stream.frames(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        # Holds the request open until the work ends, even after a disconnect, so a graceful shutdown waits for it.
        background=BackgroundTask(asyncio.wait, [task]),
    )

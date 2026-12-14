import { system } from "@minecraft/server";
import { register, registerAsync } from "@minecraft/server-gametest";
import { TickScheduler } from "../../scripts/util/TickScheduler.ts";
import { TestAssertions } from "./TestAssertions.ts";

register("TickScheduler", "rounds_up_to_ticks", (test) => {
    const assert = new TestAssertions(test);
    assert.equal([0, 1, 50, 51, 500, -5].map((ms) => TickScheduler.toTicks(ms)), [0, 1, 1, 2, 10, 0], "ticks");
    test.succeed();
});

registerAsync("TickScheduler", "delay_and_timeout", async (test) => {
    const scheduler = new TickScheduler();
    const start = system.currentTick;
    await scheduler.delay(200);
    test.assert(system.currentTick - start >= 4, `delay(200) took ${system.currentTick - start} ticks`);

    let ran = false;
    scheduler.timeout(() => (ran = true), 100);
    let cancelledRan = false;
    scheduler.timeout(() => (cancelledRan = true), 100).cancel();
    await scheduler.delay(300);
    test.assert(ran, "timeout didn't run");
    test.assert(!cancelledRan, "cancelled timeout ran");
    test.succeed();
}).maxTicks(100);

registerAsync("TickScheduler", "interval_until_cancelled", async (test) => {
    const scheduler = new TickScheduler();
    let count = 0;
    const task = scheduler.interval(() => count++, 50);
    await scheduler.delay(500);
    task.cancel();
    const atCancel = count;
    await scheduler.delay(200);
    test.assert(atCancel >= 8 && atCancel <= 11, `ran ${atCancel} times in 500 ms`);
    new TestAssertions(test).equal(count, atCancel, "runs after cancel");
    test.succeed();
}).maxTicks(100);

registerAsync("TickScheduler", "failing_callback_does_not_stop_interval", async (test) => {
    const scheduler = new TickScheduler();
    let count = 0;
    const task = scheduler.interval(() => {
        count++;
        throw new Error("expected test error, ignore");
    }, 50);
    await scheduler.delay(200);
    task.cancel();
    test.assert(count >= 2, `ran ${count} times`);
    test.succeed();
}).maxTicks(100);

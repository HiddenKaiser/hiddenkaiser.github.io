/*
Machine learning car, written by hand
*/

const MAX_TURN_RATE = 2.5; // radians per simulated second

export class Car {
    static MODEL_INPUTS = 5;
    static SPEED = 12;
    radius = 5;
    speed = Car.SPEED;

    constructor(x, y, track, network = null) {
        this.track = track;
        this.network = network;

        const [inner, outer] = [track.innerWall[0], track.outerWall[0]];
        const dx = outer.x - inner.x;
        const dy = outer.y - inner.y;
        const fraction = ((x - inner.x) * dx + (y - inner.y) * dy) / (dx * dx + dy * dy);
        this.restart(Math.max(0, Math.min(1, fraction)));
        this.x = x;
        this.y = y;
    }

    restart(start_pos = 0.25 + 0.5 * Math.random()) {
        const { x, y } = this.track.get_start_coords(start_pos);
        this.x = x;
        this.y = y;
        this.start_pos = start_pos;
        this.currentRotation = this.track.start.heading;
        this.elapsed_time = 0;
        this.steering = 0;
        this.score = 0;
        this.nextCheckpoint = 1;
        this.finishedLap = false;
        this.alive = true;
        this.crash = null;
    }

    check_crash() {
        if (this.track.collides(this.x, this.y, this.radius)) {
            this.alive = false;
            this.crash = {
                start_pos: this.start_pos,
                elapsed_time: this.elapsed_time,
                steering: this.steering,
                x: this.x,
                y: this.y,
                score: this.score,
            };
        }
    }

    move_forward(dt) {
        this.x += Math.cos(this.currentRotation) * this.speed * dt;
        this.y += Math.sin(this.currentRotation) * this.speed * dt;
    }

    update(dt, timeLimit = 30, turnRate = MAX_TURN_RATE) {
        if (!this.alive || this.finishedLap) return;

        const fromX = this.x;
        const fromY = this.y;
        this.update_training(timeLimit);
        this.currentRotation += this.steering * turnRate * dt;
        this.move_forward(dt);
        this.elapsed_time += dt;
        this.check_crash();
        if (!this.alive) return;

        const progress = this.track.measureProgress(this.nextCheckpoint, fromX, fromY, this.x, this.y);
        this.nextCheckpoint = progress.nextCheckpoint;
        this.score = Math.max(this.score, progress.fraction);
        this.finishedLap = this.nextCheckpoint === this.track.checkpoints.length;
    }

    update_training(timeLimit = 30) {
        if (!this.network) return this.steering;

        const near = this.track.lookAhead(this.nextCheckpoint, this.x, this.y, this.track.size * 0.045);
        const far = this.track.lookAhead(this.nextCheckpoint, this.x, this.y, this.track.size * 0.1);
        const headingError = target => {
            const angle = Math.atan2(target.y - this.y, target.x - this.x) - this.currentRotation;
            const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
            return Math.max(-1, Math.min(1, wrapped / (Math.PI / 4)));
        };
        const [output] = this.network.activate([
            this.x / this.track.size,
            this.y / this.track.size,
            this.elapsed_time / timeLimit,
            headingError(near),
            headingError(far),
        ]);
        this.steering = 2 * output - 1;
        return this.steering;
    }

    draw(ctx = this.track.ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.currentRotation);
        ctx.beginPath();
        ctx.arc(0, 0, this.radius, 0, 2 * Math.PI);
        ctx.fillStyle = "blue";
        ctx.fill();
        ctx.restore();
    }
}

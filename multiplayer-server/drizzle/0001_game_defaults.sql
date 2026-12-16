CREATE TABLE `game_defaults` (
	`id` integer PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`body` text NOT NULL
);

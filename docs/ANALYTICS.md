# Events for Tag Manager and Analytics

The game puts these notes into `dataLayer`. They are not sent anywhere until a tag in the container `GTM-K4N7TS9S`
uses them. The build for CrazyGames has neither the container nor the notes.

| Event name (exact) | When | Fields (data layer variables) |
| --- | --- | --- |
| `drive_pressed` | Somebody presses Drive in the menu, also while the game is still loading | `game_city`, `game_vehicle` |
| `ride_completed` | A passenger has paid | `game_city`, `game_vehicle` |
| `game_started` | The first picture is there | `start_code`, `start_device`, `start_step`, `start_seconds` |
| `game_start_failed` | The game cannot start | the same |

`game_city` is `metro_central`, `london_thames`, `tokyo_shibuya` or `cairo_nile`. `game_vehicle` is the id of the
vehicle, such as `compact_hatch`. No name, address, position or number that stays with a person is in any of them.

## To count them (done once, in the accounts of the owner)

1. Tag Manager → Triggers → New → Custom Event. Event name `drive_pressed`. The same again for `ride_completed`.
2. Variables → New → Data Layer Variable, for `game_city` and `game_vehicle`.
3. Tags → New → Google Analytics: GA4 Event. Event name `drive_pressed`, parameters `game_city` and `game_vehicle` with
   the two variables, trigger from step 1. The same for `ride_completed`. Then Submit.
4. When the events have arrived, Analytics → Admin → Events (or Key events): mark both as key events.

The container is loaded after the page itself (`site/tagManager.ts`): when the page is there and idle, or at the first
touch, click, key or turn of the wheel. Everything noted before is read then. A visit that ends in the first one or two
seconds may not be counted.

--[[
transition-rules.lua  -  Automatic stinger choice for the robot-fight event (OBS Studio 30+)

Rules (you never pick a transition by hand):
  -> Fight scene     : Fight stinger            (from any scene except the Replay scene)
  Replay -> Fight    : a random Normal stinger  (returning from a replay is not a new fight)
  -> Replay scene    : Replay stinger           (from any scene)
  -> Standby scene   : Cut, instant             (emergencies never wait for an animation)
  -> anything else   : a random Normal stinger  (any transition whose name starts with "Normal")

How: OBS's own per-scene Transition Overrides decide Fight / Replay / Standby, and the current
(default) transition is re-rolled to a random "Normal ..." after every transition. Works the same
for hotkeys, Studio Mode "Transition", clicks and obs-websocket (the OBS bridge).
Setup: Tools -> Scripts -> + -> this file. Do NOT also use Transition Table rules on these scenes.
]]

obs = obslua

local cfg = {
  fight_scene = "02 Fight",
  replay_scene = "07 Replay",
  standby_scene = "99 Standby",
  fight_stinger = "Stinger Fight Start",
  replay_stinger = "Stinger Replay",
  standby_transition = "Cut",
  normal_prefix = "Normal",
}

local last_normal = nil
local loaded = false

local function log(m) obs.script_log(obs.LOG_INFO, "[transition-rules] " .. m) end
local function warn(m) obs.script_log(obs.LOG_WARNING, "[transition-rules] " .. m) end

-- All frontend transitions as {name=source}; caller releases with source_list_release.
local function transitions()
  return obs.obs_frontend_get_transitions()
end

local function find_transition(list, name)
  for _, t in ipairs(list) do
    if obs.obs_source_get_name(t) == name then return t end
  end
  return nil
end

local function normal_names(list)
  local out = {}
  for _, t in ipairs(list) do
    local n = obs.obs_source_get_name(t)
    if n:sub(1, #cfg.normal_prefix) == cfg.normal_prefix then out[#out + 1] = n end
  end
  return out
end

local function pick_normal(names)
  if #names == 0 then return nil end
  if #names == 1 then return names[1] end
  local n
  repeat n = names[math.random(#names)] until n ~= last_normal
  return n
end

local function set_override(scene_name, transition_name)
  local src = obs.obs_get_source_by_name(scene_name)
  if src == nil then
    warn("scene not found: " .. scene_name)
    return
  end
  local ps = obs.obs_source_get_private_settings(src)
  if transition_name then
    obs.obs_data_set_string(ps, "transition", transition_name)
    obs.obs_data_set_int(ps, "transition_duration", 300)
  else
    obs.obs_data_erase(ps, "transition")
    obs.obs_data_erase(ps, "transition_duration")
  end
  obs.obs_data_release(ps)
  obs.obs_source_release(src)
end

local function program_name()
  local src = obs.obs_frontend_get_current_scene()
  if src == nil then return "" end
  local n = obs.obs_source_get_name(src)
  obs.obs_source_release(src)
  return n
end

-- Re-roll the default transition and set the overrides for the NEXT switch.
local function refresh(reroll)
  if not loaded then return end
  local list = transitions()
  local names = normal_names(list)
  local chosen = last_normal

  if reroll or chosen == nil then
    chosen = pick_normal(names)
    if chosen then
      local t = find_transition(list, chosen)
      if t then
        obs.obs_frontend_set_current_transition(t)
        last_normal = chosen
      end
    else
      warn('no transitions named "' .. cfg.normal_prefix .. ' ..." found; default transition unchanged')
    end
  end

  if find_transition(list, cfg.fight_stinger) == nil then warn("missing transition: " .. cfg.fight_stinger) end
  if find_transition(list, cfg.replay_stinger) == nil then warn("missing transition: " .. cfg.replay_stinger) end
  obs.source_list_release(list)

  -- Fight: big stinger, except when coming back from the replay.
  if program_name() == cfg.replay_scene then
    set_override(cfg.fight_scene, chosen) -- the same random normal as everything else
  else
    set_override(cfg.fight_scene, cfg.fight_stinger)
  end
  set_override(cfg.replay_scene, cfg.replay_stinger)
  set_override(cfg.standby_scene, cfg.standby_transition)
end

local function on_event(event)
  if event == obs.OBS_FRONTEND_EVENT_TRANSITION_STOPPED then
    refresh(true) -- safe moment to change the default transition
  elseif event == obs.OBS_FRONTEND_EVENT_SCENE_CHANGED then
    refresh(false) -- only the Fight override depends on where Program is now
  elseif event == obs.OBS_FRONTEND_EVENT_FINISHED_LOADING then
    loaded = true
    refresh(true)
  elseif event == obs.OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGED
      or event == obs.OBS_FRONTEND_EVENT_TRANSITION_LIST_CHANGED then
    refresh(true)
  end
end

function script_description()
  return "<b>Transition rules</b><br>Fight stinger into the fight scene, Replay stinger into the replay scene, "
    .. "Cut into Standby, and a random \"Normal ...\" stinger everywhere else (also Replay back to Fight)."
end

function script_properties()
  local p = obs.obs_properties_create()
  obs.obs_properties_add_text(p, "fight_scene", "Fight scene", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "replay_scene", "Replay scene", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "standby_scene", "Standby scene", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "fight_stinger", "Fight stinger (transition name)", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "replay_stinger", "Replay stinger (transition name)", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "standby_transition", "Standby transition", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "normal_prefix", "Random pool: transitions whose name starts with", obs.OBS_TEXT_DEFAULT)
  return p
end

function script_defaults(s)
  for k, v in pairs(cfg) do obs.obs_data_set_default_string(s, k, v) end
end

function script_update(s)
  for k, _ in pairs(cfg) do cfg[k] = obs.obs_data_get_string(s, k) end
  refresh(false)
end

function script_load(_s)
  math.randomseed(os.time())
  obs.obs_frontend_add_event_callback(on_event)
  -- When the script is added while OBS is already running, FINISHED_LOADING never comes.
  local function first()
    obs.remove_current_callback()
    loaded = true
    refresh(true)
  end
  obs.timer_add(first, 2000)
end

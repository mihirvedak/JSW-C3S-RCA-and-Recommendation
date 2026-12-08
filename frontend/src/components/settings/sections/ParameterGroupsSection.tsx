/**
 * Parameter groups: named sets of process parameters that Trend Analysis' Process Parameters
 * applies with one click ("Cooler fans", "Kiln burning"). Set up here by the master user and saved
 * with the rest of Settings; every viewer of the line sees and applies them. Each group compares
 * up to MAX_GROUP_PARAMETERS process sensors, in the order listed.
 */

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { LineConfig } from '../../../types/config'
import { MAX_GROUP_NAME, MAX_GROUP_PARAMETERS, MAX_PARAMETER_GROUPS } from '../../../types/config'
import { addRef, ensureListed, patchLine } from '../../../lib/settings-model'
import { addGroup, moveGroup, removeGroup, renameGroup, setGroupSensors } from '../../../lib/paramGroups'
import { RefList } from '../RefList'
import { Muted, Section, SettingsCard } from '../parts'
import { Button, IconButton, TextField } from '../ui'

export function ParameterGroupsSection({
  line,
  onChange,
  readOnly,
  errors,
  hidden,
  isActive,
}: {
  line: LineConfig
  onChange: (next: LineConfig) => void
  readOnly: boolean
  errors: ReadonlyMap<string, string>
  hidden: boolean
  isActive: boolean
}) {
  const groups = line.parameterGroups
  const set = (parameterGroups: LineConfig['parameterGroups']) => onChange(patchLine(line, { parameterGroups }))
  const full = groups.length >= MAX_PARAMETER_GROUPS

  return (
    <Section
      id="groups"
      title="Parameter groups"
      lead={`Named sets of process parameters that Trend Analysis compares with one click. Up to ${MAX_GROUP_PARAMETERS} parameters a group, in the order listed.`}
      hidden={hidden}
    >
      {groups.length === 0 ? (
        <SettingsCard title="No groups yet">
          <Muted>
            {readOnly
              ? 'The master user has not set up any parameter group for this line.'
              : 'Add a group, name it, and add the process parameters it compares. Viewers apply it on Trend Analysis → Process Parameters.'}
          </Muted>
        </SettingsCard>
      ) : null}

      {groups.map((g, i) => (
        <SettingsCard
          key={g.id}
          title={g.name.trim() || `Group ${i + 1}`}
          subtitle={`${g.sensors.length} of ${MAX_GROUP_PARAMETERS} parameters`}
          action={
            readOnly ? undefined : (
              <span className="st-icons">
                <IconButton icon={ArrowUp} isDisabled={i === 0} label={`Move ${g.name || 'group'} up`} onClick={() => set(moveGroup(groups, g.id, -1))} />
                <IconButton
                  icon={ArrowDown}
                  isDisabled={i === groups.length - 1}
                  label={`Move ${g.name || 'group'} down`}
                  onClick={() => set(moveGroup(groups, g.id, 1))}
                />
                <IconButton icon={Trash2} label={`Remove ${g.name || 'group'}`} onClick={() => set(removeGroup(groups, g.id))} />
              </span>
            )
          }
        >
          <div className="st-fields">
            <TextField
              label="Name"
              value={g.name}
              placeholder="Kiln burning"
              helpText={`At most ${MAX_GROUP_NAME} characters; each group's name is its own.`}
              isReadOnly={readOnly}
              errorText={errors.get(`parameterGroups.${i}.name`)}
              onChange={(value) => set(renameGroup(groups, g.id, value))}
            />
            <RefList
              line={line}
              refs={g.sensors}
              ordered
              onChange={(refs) => set(setGroupSensors(groups, g.id, refs))}
              onAdd={(pick) => {
                const listed = ensureListed(line, pick)
                const current = listed.parameterGroups.find((x) => x.id === g.id)?.sensors ?? g.sensors
                onChange(patchLine(listed, { parameterGroups: setGroupSensors(listed.parameterGroups, g.id, addRef(current, pick)) }))
              }}
              readOnly={readOnly || g.sensors.length >= MAX_GROUP_PARAMETERS}
              addLabel="Add a parameter"
              pickerTitle={`Process parameter for ${g.name.trim() || 'the group'}`}
              emptyText="No parameter yet: the group cannot be saved until it has one."
              isActive={isActive}
            />
            {!readOnly && g.sensors.length >= MAX_GROUP_PARAMETERS ? <Muted>{`The group is full (${MAX_GROUP_PARAMETERS}). Remove one to add another.`}</Muted> : null}
            {errors.get(`parameterGroups.${i}.sensors`) ? <span className="st-error">{errors.get(`parameterGroups.${i}.sensors`)}</span> : null}
          </div>
        </SettingsCard>
      ))}

      {readOnly ? null : (
        <div className="st-actions st-actions--start">
          <Button size="sm" label="Add group" leadingIcon={<Plus />} isDisabled={full} onClick={() => set(addGroup(groups))} />
          {full ? <Muted>{`A line keeps at most ${MAX_PARAMETER_GROUPS} groups.`}</Muted> : null}
          {errors.get('parameterGroups') ? <span className="st-error">{errors.get('parameterGroups')}</span> : null}
        </div>
      )}
    </Section>
  )
}

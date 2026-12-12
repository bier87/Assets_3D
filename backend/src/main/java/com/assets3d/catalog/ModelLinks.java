package com.assets3d.catalog;

import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;

@RestController
@RequestMapping("/api/model-links")
public class ModelLinks {
    public enum Target {
        asset("ASSET"), building("BUILDING"), floor("BUILDING_FLOOR"), room("ROOM");
        final String table;
        Target(String table){this.table=table;}
        Object key(String id){
            if(this!=asset)return id;
            try{return Long.valueOf(id);}
            catch(NumberFormatException ex){throw new ResponseStatusException(HttpStatus.BAD_REQUEST);}
        }
    }

    private final JdbcTemplate db;
    public ModelLinks(JdbcTemplate db){this.db=db;}

    @GetMapping
    public Map<String,Long> counts(){
        Map<String,Long> totals=new HashMap<>();
        for(var t:Target.values()){
            db.query("SELECT MODEL_ID, COUNT(*) FROM "+t.table+" WHERE MODEL_ID IS NOT NULL GROUP BY MODEL_ID",
                rs->{totals.merge(rs.getString(1),rs.getLong(2),Long::sum);});
        }
        return totals;
    }

    public record Link(@NotBlank @Size(max=36) String modelId) {}

    @PutMapping("/{target}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void assign(@PathVariable Target target,@PathVariable String id,@Valid @RequestBody Link input){
        var rows=db.query("SELECT FILE_KEY FROM MODEL_3D WHERE ENTRY_ID=? FOR UPDATE",
            (rs,n)->rs.getString(1),input.modelId());
        if(rows.isEmpty() || rows.get(0)==null)throw new ResponseStatusException(HttpStatus.CONFLICT);
        update(target,id,input.modelId());
    }

    @DeleteMapping("/{target}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void detach(@PathVariable Target target,@PathVariable String id){
        update(target,id,null);
    }

    private void update(Target target,String id,String modelId){
        String table=target.table;
        Object key=target.key(id);
        int changed=db.update("UPDATE "+table+" SET MODEL_ID=? WHERE "+table+"_ID=?"+
            (target==Target.asset?" AND IS_LOCKED=0":""),modelId,key);
        if(changed==0){
            if(target==Target.asset && !db.queryForList("SELECT ASSET_ID FROM ASSET WHERE ASSET_ID=?",key).isEmpty())
                throw new ResponseStatusException(HttpStatus.LOCKED);
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
